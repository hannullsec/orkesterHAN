package cli

import (
	"errors"
	"fmt"
	"io"
	"net/url"
	"path/filepath"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/spf13/cobra"
)

type playbookTaskDTO struct {
	ID         string   `json:"id"`
	Goal       string   `json:"goal"`
	Accept     string   `json:"accept"`
	Deps       []string `json:"deps,omitempty"`
	Parallel   bool     `json:"parallel"`
	HITL       bool     `json:"hitl"`
	Status     string   `json:"status"`
	Round      int      `json:"round"`
	Summary    string   `json:"summary,omitempty"`
	LastError  string   `json:"lastError,omitempty"`
	Checkpoint string   `json:"checkpoint,omitempty"`
	Tokens     int64    `json:"tokens"`
}
type playbookRunDTO struct {
	ID             string            `json:"id"`
	Path           string            `json:"path"`
	Dir            string            `json:"dir"`
	Engine         string            `json:"engine"`
	Status         string            `json:"status"`
	StopReason     string            `json:"stopReason,omitempty"`
	LastCheckpoint string            `json:"lastCheckpoint,omitempty"`
	Checkpoints    int               `json:"checkpoints"`
	Tokens         int64             `json:"tokens"`
	Digest         string            `json:"digest,omitempty"`
	Log            []string          `json:"log"`
	Tasks          []playbookTaskDTO `json:"tasks"`
	StartedAt      time.Time         `json:"startedAt"`
}
type playbookRunEnvelopeDTO struct {
	Run playbookRunDTO `json:"run"`
}
type playbookRunListDTO struct {
	Runs []playbookRunDTO `json:"runs"`
}
type playbookNextDTO struct {
	Dispatch []playbookTaskDTO `json:"dispatch"`
	Ready    []playbookTaskDTO `json:"ready"`
}
type playbookStartDTO struct {
	Path      string `json:"path"`
	Dir       string `json:"dir,omitempty"`
	Engine    string `json:"engine,omitempty"`
	Model     string `json:"model,omitempty"`
	CodexHome string `json:"codexHome,omitempty"`
	CodexSlot string `json:"codexSlot,omitempty"`
	MaxRounds int    `json:"maxRounds,omitempty"`
	Parallel  int    `json:"parallel,omitempty"`
	Full      bool   `json:"full,omitempty"`
}

const playbookPollInterval = 2 * time.Second

func newPlaybookCommand(ctx *commandContext) *cobra.Command {
	cmd := &cobra.Command{Use: "playbook", Aliases: []string{"playbooks"}, Short: "Run markdown playbooks through gated worker rounds (orkesterHAN)"}
	cmd.AddCommand(newPlaybookRunCommand(ctx), newPlaybookStatusCommand(ctx), newPlaybookCancelCommand(ctx), newPlaybookListCommand(ctx), newPlaybookNextCommand(ctx))
	return cmd
}

func absPath(p string) (string, error) {
	if strings.TrimSpace(p) == "" {
		return "", nil
	}
	return filepath.Abs(p)
}

func newPlaybookRunCommand(ctx *commandContext) *cobra.Command {
	var body playbookStartDTO
	var detach, jsonOutput bool
	cmd := &cobra.Command{Use: "run <playbook.md>", Short: "Run a playbook in the daemon and follow it", Args: usageArgs(cobra.ExactArgs(1)), RunE: func(cmd *cobra.Command, args []string) error {
		var err error
		if body.Path, err = absPath(args[0]); err != nil {
			return usageError{err}
		}
		if body.Dir, err = absPath(body.Dir); err != nil {
			return usageError{err}
		}
		if body.Engine != "" && body.Engine != "claude" && body.Engine != "codex" {
			return usageError{errors.New("--engine must be claude or codex")}
		}
		if body.MaxRounds < 0 || body.MaxRounds > 3 || body.Parallel < 0 || body.Parallel > 3 {
			return usageError{errors.New("--max-rounds and --parallel must be between 1 and 3")}
		}
		var started playbookRunEnvelopeDTO
		if err := ctx.postJSON(cmd.Context(), "playbook-runs", body, &started); err != nil {
			return err
		}
		if detach {
			if jsonOutput {
				return writeJSON(cmd.OutOrStdout(), started)
			}
			_, err := fmt.Fprintf(cmd.OutOrStdout(), "started playbook run %s\n", started.Run.ID)
			return err
		}
		run, err := followPlaybookRun(cmd, ctx, started.Run.ID, !jsonOutput)
		if err != nil {
			return err
		}
		if jsonOutput {
			if err := writeJSON(cmd.OutOrStdout(), playbookRunEnvelopeDTO{Run: run}); err != nil {
				return err
			}
		}
		if run.Status != "completed" {
			cmd.SilenceUsage = true
			return fmt.Errorf("playbook %s: %s", run.Status, run.StopReason)
		}
		return nil
	}}
	cmd.Flags().StringVar(&body.Dir, "dir", "", "Git working directory (defaults to the playbook's folder)")
	cmd.Flags().StringVar(&body.Engine, "engine", "claude", "Worker CLI: claude or codex")
	cmd.Flags().StringVar(&body.Model, "model", "", "Worker model (for example haiku)")
	cmd.Flags().StringVar(&body.CodexHome, "codex-home", "", "CODEX_HOME for codex workers (overrides --slot)")
	cmd.Flags().StringVar(&body.CodexSlot, "slot", "", `Codex account slot for codex workers: "auto" (default, emptiest per round) or 1, 2, 3`)
	cmd.Flags().IntVar(&body.MaxRounds, "max-rounds", 3, "Gate rounds per task (1-3)")
	cmd.Flags().IntVar(&body.Parallel, "parallel", 3, "Parallel workers for [P] tasks (1-3)")
	cmd.Flags().BoolVar(&body.Full, "full", false, "Load the worker's full user config (MCP, settings, skills)")
	cmd.Flags().BoolVar(&detach, "detach", false, "Start the run and return without following it")
	cmd.Flags().BoolVar(&jsonOutput, "json", false, "Print the final run as JSON")
	return cmd
}

// followPlaybookRun polls the run and prints new log lines until it ends.
func followPlaybookRun(cmd *cobra.Command, ctx *commandContext, id string, print bool) (playbookRunDTO, error) {
	seen := 0
	for {
		var env playbookRunEnvelopeDTO
		if err := ctx.getJSON(cmd.Context(), "playbook-runs/"+url.PathEscape(id), &env); err != nil {
			return playbookRunDTO{}, err
		}
		if print {
			for ; seen < len(env.Run.Log); seen++ {
				if _, err := fmt.Fprintf(cmd.OutOrStdout(), "[playbook] %s\n", env.Run.Log[seen]); err != nil {
					return playbookRunDTO{}, err
				}
			}
		}
		if env.Run.Status != "running" {
			return env.Run, nil
		}
		select {
		case <-cmd.Context().Done():
			return playbookRunDTO{}, cmd.Context().Err()
		default:
		}
		ctx.deps.Sleep(playbookPollInterval)
	}
}

func newPlaybookStatusCommand(ctx *commandContext) *cobra.Command {
	var jsonOutput bool
	cmd := &cobra.Command{Use: "status <run-id>", Short: "Show a run's task table and digest", Args: usageArgs(cobra.ExactArgs(1)), RunE: func(cmd *cobra.Command, args []string) error {
		var env playbookRunEnvelopeDTO
		if err := ctx.getJSON(cmd.Context(), "playbook-runs/"+url.PathEscape(args[0]), &env); err != nil {
			return err
		}
		if jsonOutput {
			return writeJSON(cmd.OutOrStdout(), env)
		}
		return writePlaybookRun(cmd.OutOrStdout(), env.Run)
	}}
	cmd.Flags().BoolVar(&jsonOutput, "json", false, "Print JSON")
	return cmd
}

func newPlaybookCancelCommand(ctx *commandContext) *cobra.Command {
	return &cobra.Command{Use: "cancel <run-id>", Short: "Stop a running playbook (in-flight tasks are rolled back)", Args: usageArgs(cobra.ExactArgs(1)), RunE: func(cmd *cobra.Command, args []string) error {
		var env playbookRunEnvelopeDTO
		if err := ctx.postJSON(cmd.Context(), "playbook-runs/"+url.PathEscape(args[0])+"/cancel", struct{}{}, &env); err != nil {
			return err
		}
		_, err := fmt.Fprintf(cmd.OutOrStdout(), "stopping playbook run %s\n", env.Run.ID)
		return err
	}}
}

func writePlaybookRun(out io.Writer, r playbookRunDTO) error {
	if _, err := fmt.Fprintf(out, "%s  %s  %s  token=%d\n", r.ID, r.Status, r.Path, r.Tokens); err != nil {
		return err
	}
	tw := tabwriter.NewWriter(out, 0, 4, 2, ' ', 0)
	_, _ = fmt.Fprintln(tw, "TASK\tSTATUS\tROUND\tCHECKPOINT\tSUMMARY")
	for _, t := range r.Tasks {
		cp := t.Checkpoint
		if len(cp) > 7 {
			cp = cp[:7]
		}
		_, _ = fmt.Fprintf(tw, "%s\t%s\t%d\t%s\t%s\n", t.ID, t.Status, t.Round, cp, t.Summary)
	}
	if err := tw.Flush(); err != nil {
		return err
	}
	if r.Digest != "" {
		_, err := fmt.Fprintf(out, "\n%s\n", r.Digest)
		return err
	}
	return nil
}

func newPlaybookListCommand(ctx *commandContext) *cobra.Command {
	var jsonOutput bool
	cmd := &cobra.Command{Use: "list", Short: "List playbook runs", Args: usageArgs(cobra.NoArgs), RunE: func(cmd *cobra.Command, _ []string) error {
		var list playbookRunListDTO
		if err := ctx.getJSON(cmd.Context(), "playbook-runs", &list); err != nil {
			return err
		}
		if jsonOutput {
			return writeJSON(cmd.OutOrStdout(), list)
		}
		tw := tabwriter.NewWriter(cmd.OutOrStdout(), 0, 4, 2, ' ', 0)
		_, _ = fmt.Fprintln(tw, "RUN\tSTATUS\tSTARTED\tPLAYBOOK")
		for _, r := range list.Runs {
			_, _ = fmt.Fprintf(tw, "%s\t%s\t%s\t%s\n", r.ID, r.Status, r.StartedAt.Local().Format("2006-01-02 15:04"), r.Path)
		}
		return tw.Flush()
	}}
	cmd.Flags().BoolVar(&jsonOutput, "json", false, "Print JSON")
	return cmd
}

func newPlaybookNextCommand(ctx *commandContext) *cobra.Command {
	var jsonOutput bool
	cmd := &cobra.Command{Use: "next <playbook.md>", Short: "Show the deterministic next task(s) of a playbook", Args: usageArgs(cobra.ExactArgs(1)), RunE: func(cmd *cobra.Command, args []string) error {
		path, err := absPath(args[0])
		if err != nil {
			return usageError{err}
		}
		var next playbookNextDTO
		if err := ctx.getJSON(cmd.Context(), "playbooks/next?path="+url.QueryEscape(path), &next); err != nil {
			return err
		}
		if jsonOutput {
			return writeJSON(cmd.OutOrStdout(), next)
		}
		if len(next.Dispatch) == 0 {
			_, err := fmt.Fprintln(cmd.OutOrStdout(), "no ready task")
			return err
		}
		for _, t := range next.Dispatch {
			if _, err := fmt.Fprintf(cmd.OutOrStdout(), "%s\t%s\n", t.ID, strings.SplitN(t.Goal, "\n", 2)[0]); err != nil {
				return err
			}
		}
		return nil
	}}
	cmd.Flags().BoolVar(&jsonOutput, "json", false, "Print JSON")
	return cmd
}
