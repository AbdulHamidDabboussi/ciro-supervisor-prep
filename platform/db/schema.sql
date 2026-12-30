-- Idempotent. Applied by scripts/seed.ts and by the test harness.

-- Accounts (table and column names are better-auth's).
create table if not exists "user" (
  "id" text primary key, "name" text not null, "email" text not null unique,
  "emailVerified" boolean not null default false, "image" text,
  "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now()
);
create table if not exists "session" (
  "id" text primary key, "expiresAt" timestamptz not null, "token" text not null unique,
  "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now(),
  "ipAddress" text, "userAgent" text,
  "userId" text not null references "user"("id") on delete cascade
);
create table if not exists "account" (
  "id" text primary key, "accountId" text not null, "providerId" text not null,
  "userId" text not null references "user"("id") on delete cascade,
  "accessToken" text, "refreshToken" text, "idToken" text,
  "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text,
  "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now()
);
create table if not exists "verification" (
  "id" text primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default now(), "updatedAt" timestamptz not null default now()
);
create table if not exists "rateLimit" (
  "id" text primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null
);

create table if not exists failed_sign_in (email text not null, at timestamptz not null default now());
create index if not exists failed_sign_in_email on failed_sign_in(email, at);

-- Content. Nothing here is specific to CIRO: an exam is a blueprint plus items.
create table if not exists exam (
  id text primary key, name text not null, short text not null, body text not null,
  -- live: sold. repair: open for free practice, not sold, no readiness estimate.
  state text not null check (state in ('live','repair')),
  questions int not null, minutes int not null, set_questions int not null default 0,
  facts jsonb not null, position int not null
);
create table if not exists section (
  exam_id text not null references exam(id), n int not null, title text not null,
  weight int not null, summary text not null, primary key (exam_id, n)
);
create table if not exists outcome (
  exam_id text not null, id text not null, section int not null, statement text not null,
  level text not null, primary key (exam_id, id),
  foreign key (exam_id, section) references section(exam_id, n)
);
create table if not exists guide (
  exam_id text not null, section int not null, markdown text not null, primary key (exam_id, section),
  foreign key (exam_id, section) references section(exam_id, n)
);
-- An item keeps its id forever. Its wording lives in immutable versions, so an old
-- attempt always points at exactly what the candidate saw.
create table if not exists item (
  id text primary key, exam_id text not null references exam(id),
  -- null once the item is withdrawn from the bank
  current_version bigint, free boolean not null default false
);
create table if not exists item_version (
  id bigint generated always as identity primary key,
  item_id text not null references item(id), hash text not null,
  section int not null, outcome text not null, level text not null, difficulty text not null,
  set_key text, scenario text, stem text not null, options jsonb not null, answer text not null,
  rationale text not null, refs jsonb not null, source_quote text,
  flags text[] not null default '{}',
  -- held: kept out of mocks and out of the readiness estimate.
  held boolean not null default false,
  -- pulled: a report was upheld. Shown to nobody until a new version replaces it.
  pulled boolean not null default false,
  created_at timestamptz not null default now(), unique (item_id, hash)
);
create index if not exists item_exam on item(exam_id);

-- Learning.
create table if not exists target (
  user_id text not null references "user"("id") on delete cascade, exam_id text not null references exam(id),
  exam_date date, primary key (user_id, exam_id)
);
-- The one question a learner has open. A refresh shows the same question again.
-- focus: a section number, null for the whole exam, or -1 for missed questions only.
create table if not exists served (
  user_id text not null references "user"("id") on delete cascade, exam_id text not null references exam(id),
  item_id text not null references item(id), focus int, at timestamptz not null default now(),
  primary key (user_id, exam_id)
);
create table if not exists mock (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user"("id") on delete cascade, exam_id text not null references exam(id),
  started_at timestamptz not null default now(), ends_at timestamptz not null, submitted_at timestamptz,
  correct int, total int not null
);
create unique index if not exists one_open_mock on mock(user_id, exam_id) where submitted_at is null;
create table if not exists mock_item (
  mock_id uuid not null references mock(id) on delete cascade, pos int not null,
  version_id bigint not null references item_version(id), chosen text, flagged boolean not null default false,
  primary key (mock_id, pos)
);
create table if not exists attempt (
  id bigint generated always as identity primary key,
  user_id text not null references "user"("id") on delete cascade,
  version_id bigint not null references item_version(id), item_id text not null references item(id),
  chosen text, correct boolean not null, mode text not null check (mode in ('practice','mock','import')),
  first_seen boolean not null, at timestamptz not null default now()
);
create index if not exists attempt_user on attempt(user_id, item_id);
create index if not exists attempt_item on attempt(item_id);
create table if not exists review (
  user_id text not null references "user"("id") on delete cascade, item_id text not null references item(id),
  stage int not null, due_at timestamptz not null, primary key (user_id, item_id)
);

-- Money.
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  user_id text references "user"("id") on delete set null, product_id text not null,
  amount_cents int not null, currency text not null default 'cad',
  state text not null default 'pending' check (state in ('pending','paid','refunded')),
  provider_ref text, created_at timestamptz not null default now(), paid_at timestamptz
);
create table if not exists entitlement (
  order_id uuid not null references orders(id), user_id text not null references "user"("id") on delete cascade,
  exam_id text not null references exam(id), starts_at timestamptz not null default now(),
  ends_at timestamptz not null, primary key (order_id, exam_id)
);

-- Quality loop.
create table if not exists report (
  id bigint generated always as identity primary key,
  user_id text references "user"("id") on delete set null, item_id text not null references item(id),
  version_id bigint not null references item_version(id), reason text not null, note text not null default '',
  state text not null default 'open' check (state in ('open','upheld','dismissed')),
  created_at timestamptz not null default now(), resolved_at timestamptz
);
