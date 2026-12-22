-- Safe non-destructive migration for Cloudflare D1
-- Adds the missing `name` column to existing `users` table without dropping or deleting any rows.
ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT 'Admin';
