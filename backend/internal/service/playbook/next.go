package playbook

import "sort"

// Status is the lifecycle of one task inside a run.
type Status string

// Task statuses. Done/Skipped/Passed are terminal-good, Failed/Stalled stop the run.
const (
	StatusPending Status = "pending"
	StatusRunning Status = "running"
	StatusPassed  Status = "passed"
	StatusDone    Status = "done" // already ticked before this run
	StatusSkipped Status = "skipped"
	StatusFailed  Status = "failed"
	StatusStalled Status = "stalled"
)

func (s Status) complete() bool { return s == StatusPassed || s == StatusDone }

// Next returns the ready tasks in deterministic dispatch order: pending, not
// HITL, and every dependency complete. Ties are broken by priority, then fewer
// dependencies, then playbook order (Taskmaster's find-next-task rule).
func Next(tasks []Task, status map[string]Status) []Task {
	var ready []Task
	for _, t := range tasks {
		if status[t.ID] != StatusPending || t.HITL {
			continue
		}
		ok := true
		for _, d := range t.Deps {
			if !status[d].complete() {
				ok = false
				break
			}
		}
		if ok {
			ready = append(ready, t)
		}
	}
	order := map[string]int{}
	for i, t := range tasks {
		order[t.ID] = i
	}
	sort.SliceStable(ready, func(i, j int) bool {
		a, b := ready[i], ready[j]
		if a.Priority != b.Priority {
			return a.Priority < b.Priority
		}
		if len(a.Deps) != len(b.Deps) {
			return len(a.Deps) < len(b.Deps)
		}
		return order[a.ID] < order[b.ID]
	})
	return ready
}

// Dispatch picks what to start now given the running set and free slots.
// A non-[P] task only starts alone; [P] tasks fill up to the slot limit.
func Dispatch(tasks []Task, status map[string]Status, running, slots int) []Task {
	ready := Next(tasks, status)
	if len(ready) == 0 || running >= slots {
		return nil
	}
	if running == 0 && !ready[0].Parallel {
		return ready[:1]
	}
	var out []Task
	for _, t := range ready {
		if !t.Parallel {
			continue
		}
		if running+len(out) >= slots {
			break
		}
		out = append(out, t)
	}
	return out
}
