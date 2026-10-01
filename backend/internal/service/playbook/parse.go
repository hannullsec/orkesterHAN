// Package playbook runs a markdown checklist item by item through clean worker
// runs, gating every item with its own acceptance command (Orkestra A8).
//
// Playbook format (compatible with the A4 playbook.ps1 script):
//
//   - [ ] T001: create merhaba.txt
//     kabul: (Get-Content merhaba.txt -Raw).Trim() -eq 'merhaba dunya'
//     dosyalar: merhaba.txt
//   - [ ] T002: [P] parallel-safe item
//     bagimli: T001
//     oncelik: yuksek
//   - [ ] T003: needs a human <!-- HITL: reason -->
//
// Indented lines belong to the item above; `kabul:` (acceptance), `dosyalar:`
// (files), `bagimli:` (dependencies) and `oncelik:` (priority) are fields, any
// other indented line extends the goal text.
package playbook

import (
	"bufio"
	"fmt"
	"regexp"
	"strings"
)

// Priority ranks ready tasks; lower runs first.
type Priority int

// Priority levels accepted by the `oncelik:` field.
const (
	PriorityHigh   Priority = 0
	PriorityMedium Priority = 1
	PriorityLow    Priority = 2
)

// Task is one parsed playbook item.
type Task struct {
	ID       string   `json:"id"`
	Goal     string   `json:"goal"`
	Accept   string   `json:"accept"`
	Files    string   `json:"files,omitempty"`
	Deps     []string `json:"deps,omitempty"`
	Parallel bool     `json:"parallel"`
	HITL     bool     `json:"hitl"`
	Done     bool     `json:"done"`
	Priority Priority `json:"priority"`
	// Line is the zero-based line of the checkbox, used to tick it off.
	Line int `json:"line"`
	// explicitDeps records whether `bagimli:` replaced the implicit order.
	explicitDeps bool
}

var (
	itemRe  = regexp.MustCompile(`^\s*- \[( |x|X)\] (.+)$`)
	idRe    = regexp.MustCompile(`^(T\d+)\s*[:.\-]\s*`)
	fieldRe = regexp.MustCompile("^(kabul|accept|dosyalar|files|bagimli|bağımlı|deps|oncelik|öncelik|priority)\\s*:\\s*`?(.+?)`?$")
	pRe     = regexp.MustCompile(`(^|\s)\[P\](\s|$)`)
	hitlRe  = regexp.MustCompile(`<!--\s*HITL`)
)

// Parse reads playbook markdown into tasks and resolves implicit dependencies:
// a task without `bagimli:` depends on every earlier task, except that a [P]
// task without `bagimli:` depends on nothing (it is parallel-safe).
func Parse(text string) ([]Task, error) {
	var tasks []Task
	var cur *Task
	flush := func() {
		if cur != nil {
			tasks = append(tasks, *cur)
			cur = nil
		}
	}
	sc := bufio.NewScanner(strings.NewReader(text))
	sc.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
	for i := 0; sc.Scan(); i++ {
		line := strings.TrimRight(sc.Text(), "\r")
		if m := itemRe.FindStringSubmatch(line); m != nil {
			flush()
			goal := strings.TrimSpace(m[2])
			t := Task{Line: i, Done: m[1] != " ", Priority: PriorityMedium, HITL: hitlRe.MatchString(goal)}
			if idm := idRe.FindStringSubmatch(goal); idm != nil {
				t.ID = idm[1]
			}
			t.Parallel = pRe.MatchString(goal)
			t.Goal = goal
			cur = &t
			continue
		}
		if cur == nil {
			continue
		}
		if strings.TrimSpace(line) == "" {
			continue
		}
		if line[0] != ' ' && line[0] != '\t' {
			flush()
			continue
		}
		field := strings.Trim(strings.TrimSpace(line), "`")
		if m := fieldRe.FindStringSubmatch(field); m != nil {
			val := strings.TrimSpace(m[2])
			switch m[1] {
			case "kabul", "accept":
				cur.Accept = val
			case "dosyalar", "files":
				cur.Files = val
			case "bagimli", "bağımlı", "deps":
				cur.explicitDeps = true
				cur.Deps = splitList(val)
			default:
				p, err := parsePriority(val)
				if err != nil {
					return nil, fmt.Errorf("line %d: %w", i+1, err)
				}
				cur.Priority = p
			}
			continue
		}
		cur.Goal += "\n" + strings.TrimSpace(line)
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	flush()

	seen := map[string]bool{}
	for i := range tasks {
		if tasks[i].ID == "" {
			tasks[i].ID = fmt.Sprintf("M%03d", i+1)
		}
		if seen[tasks[i].ID] {
			return nil, fmt.Errorf("duplicate task id %s", tasks[i].ID)
		}
		seen[tasks[i].ID] = true
	}
	for i := range tasks {
		t := &tasks[i]
		if t.explicitDeps {
			for _, d := range t.Deps {
				if !seen[d] {
					return nil, fmt.Errorf("%s depends on unknown task %s", t.ID, d)
				}
			}
			continue
		}
		// Orkestra O4: [P] means parallel-safe, so without `bagimli:` it waits
		// for nothing and joins the first parallel batch it can.
		if t.Parallel {
			continue
		}
		for j := 0; j < i; j++ {
			t.Deps = append(t.Deps, tasks[j].ID)
		}
	}
	return tasks, nil
}

func splitList(v string) []string {
	var out []string
	for _, f := range strings.FieldsFunc(v, func(r rune) bool { return r == ',' || r == ' ' || r == ';' }) {
		if f = strings.TrimSpace(f); f != "" && f != "-" {
			out = append(out, f)
		}
	}
	return out
}

func parsePriority(v string) (Priority, error) {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "yuksek", "yüksek", "high":
		return PriorityHigh, nil
	case "orta", "medium", "":
		return PriorityMedium, nil
	case "dusuk", "düşük", "low":
		return PriorityLow, nil
	}
	return 0, fmt.Errorf("unknown priority %q", v)
}

// TickLine marks the checkbox on the given zero-based line as done.
func TickLine(text string, line int) string {
	lines := strings.Split(text, "\n")
	if line >= 0 && line < len(lines) {
		lines[line] = strings.Replace(lines[line], "- [ ]", "- [x]", 1)
	}
	return strings.Join(lines, "\n")
}
