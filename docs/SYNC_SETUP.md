# Cloud sync setup (laptop <-> iPad)

Sync is **optional and off by default** — the app is fully local until you add
Supabase keys. This is a one-time backend setup for a single user (you).

## 1. Create a Supabase project

1. Sign up at https://supabase.com and create a project (free tier is fine to start).
2. **Settings -> API**: copy the **Project URL** and the **anon public** key.

## 2. Add your keys

Copy `.env.example` to `.env.local` and fill in:

```
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR-ANON-KEY
```

Restart `npm run dev`. A **Sign in / Sync** control appears in the top bar once
the keys are present.

## 3. Create the table (SQL editor -> run)

```sql
create table public.photos (
  id text not null,
  user_id uuid not null references auth.users on delete cascade,
  name text not null,
  size bigint not null,
  last_modified bigint not null,
  updated_at bigint not null,
  record jsonb not null,
  primary key (id, user_id)
);

alter table public.photos enable row level security;

create policy "own rows" on public.photos
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
```

## 4. Create the originals bucket

1. **Storage -> New bucket** -> name it `originals` (keep it **private**).
2. Add RLS policies so a user only touches their own folder (on `storage.objects`):

```sql
create policy "own originals read" on storage.objects
  for select using (bucket_id = 'originals' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "own originals write" on storage.objects
  for insert with check (bucket_id = 'originals' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "own originals update" on storage.objects
  for update using (bucket_id = 'originals' and (storage.foldername(name))[1] = auth.uid()::text);
```

Originals are stored at `originals/<user-id>/<photo-id>` (the id is base64url-encoded).

## 5. Create your user

**Authentication -> Users -> Add user** (email + password). That's the account you
sign into on both the laptop and the iPad.

## 6. Use it

- On each device: open the app, **Sign in**, then **Sync now**.
- Sync is last-write-wins per photo (newest `updatedAt` wins) and moves both the
  edits/ratings **and** the original files, so you can cull/edit on either device.

## Notes / ceilings (current cut)

- Full original re-uploads on any change (no chunked/resumable diff yet).
- No delete propagation (deleting on one device doesn't remove it on the other).
- Whole-library scan per sync. Fine for one user + two devices; revisit if slow.
- Cost: originals dominate storage/egress. If the free tier gets tight, move
  originals to Cloudflare R2 (no egress fees) and keep Supabase for auth+metadata.
- To reach it from the iPad over the internet (not just your LAN), host the built
  app on Netlify/Vercel/Cloudflare Pages and open that URL on the iPad.

```

```
