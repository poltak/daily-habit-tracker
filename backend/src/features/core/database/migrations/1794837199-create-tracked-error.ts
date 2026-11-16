import { sql } from "kysely";
import { defineMigration } from "../migration.js";

export const migration = defineMigration({
  async up(db) {
    // Messages can contain private data. Only the owning user can read them;
    // do not forward these records to an outside service.
    await sql`
      create table tracked_error (
        id uuid primary key default gen_random_uuid(),
        user_id text not null references "user" (id) on delete cascade,
        level text not null check (level in ('info', 'warning', 'error')),
        key text not null,
        title text not null,
        message text not null,
        source text not null check (source in ('frontend', 'backend')),
        path text,
        details jsonb,
        count integer not null default 1 check (count > 0),
        first_seen_at timestamptz not null default now(),
        last_seen_at timestamptz not null default now(),
        resolved_at timestamptz,
        dismissed_at timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      )
    `.execute(db);
    await sql`
      create trigger tracked_error_set_updated_at_trigger
        before update on tracked_error
        for each row
        when (old.* is distinct from new.*)
        execute function set_updated_at()
    `.execute(db);
    await sql`
      create unique index tracked_error_open_key_index
        on tracked_error (user_id, key)
        where resolved_at is null and dismissed_at is null
    `.execute(db);
    await sql`
      create index tracked_error_user_last_seen_index
        on tracked_error (user_id, last_seen_at desc)
    `.execute(db);
  },
});
