package store

// Orkestra: oturum başına Codex slotu (CODEX_HOME) kaydı. sqlc yerine elle
// yazılmış küçük sorgular; upstream'in üretilmiş koduna dokunmamak için.

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
)

// SetSessionCodexSlot records which Codex slot a session was spawned with.
// Re-recording the same session replaces the previous choice.
func (s *Store) SetSessionCodexSlot(ctx context.Context, id domain.SessionID, slotID, codexHome string) error {
	if err := s.writeMu.LockContext(ctx); err != nil {
		return err
	}
	defer s.writeMu.Unlock()
	_, err := s.writeDB.ExecContext(ctx,
		`INSERT INTO orkestra_session_codex_slots (session_id, slot_id, codex_home, created_at)
		 VALUES (?, ?, ?, ?)
		 ON CONFLICT(session_id) DO UPDATE SET slot_id = excluded.slot_id, codex_home = excluded.codex_home`,
		string(id), slotID, codexHome, time.Now().UTC().Format(time.RFC3339Nano))
	if err != nil {
		return fmt.Errorf("set session %s codex slot: %w", id, err)
	}
	return nil
}

// GetSessionCodexSlot returns the Codex slot recorded for a session.
func (s *Store) GetSessionCodexSlot(ctx context.Context, id domain.SessionID) (slotID, codexHome string, ok bool, err error) {
	row := s.readDB.QueryRowContext(ctx,
		`SELECT slot_id, codex_home FROM orkestra_session_codex_slots WHERE session_id = ?`, string(id))
	if err := row.Scan(&slotID, &codexHome); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", "", false, nil
		}
		return "", "", false, fmt.Errorf("get session %s codex slot: %w", id, err)
	}
	return slotID, codexHome, true, nil
}
