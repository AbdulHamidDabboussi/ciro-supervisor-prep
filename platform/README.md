# Exam prep platform (prototype)

A server-rendered version of the site in `../app`, built to test whether this can be a product: accounts, server-side marking, spaced review, timed mock papers, paid passes, problem reports, and checks on question quality. It reads the same exam data (`../exams.json`) and changes none of it. `../app` and its deployment are untouched.

## Run it

Needs Node 22.22 or later. No database to install: local development uses an embedded Postgres in `.data/`.

    npm install
    npm run dev        # loads the exam data, then http://localhost:5173

Checkout is a test page until Stripe keys are set. Confirmation and reset emails are printed in the terminal. Set `ADMIN_EMAILS` to open `/admin`. All settings are in `.env.example`.

| Command | What it does |
|---|---|
| `npm test` | Unit and database tests. Set `TEST_DATABASE_URL` to run them on a real Postgres server |
| `npm run e2e` | Walks the whole product in a browser, against a running server |
| `npm run audit` | How much of each bank can be answered from the shape of the options. Fails above 35% |
| `npm run typecheck`, `npm run build`, `npm start` | Production needs `DATABASE_URL`, `BETTER_AUTH_SECRET`, `CLIENT_IP_HEADER` and a mail key |

## How it fits together

- `db/schema.sql`: the data model. An item keeps its id forever; its wording lives in immutable versions, so an old answer always points at what the person saw.
- `app/lib/`: pure logic. `quality.ts` (option-length cues), `form.ts` (paper assembly from any blueprint), `learning.ts` (review spacing, score range), `products.ts`.
- `app/server/`: `practice.ts`, `mock.ts`, `billing.ts`, `content.ts` (import), `auth.ts`.
- `app/routes/`: pages. Loaders and actions run on the server.

## Rules the code keeps

- The answer and explanation are sent only after a question is answered, or a paper is handed in.
- The server keeps the clock. A paper past its time is handed in when next opened.
- A bank is sold only if the questions left after flagging score 35% or less for "pick the longest", and can fill a paper. Otherwise it is `repair`: free practice, no mock, no score range.
- An upheld report hides that question from everyone until a new version replaces it.
- No pass mark is shown, because none is published.

## Not done

Privacy terms and refund policy (placeholders at `/policies`), French, flashcards, team accounts, error monitoring, backups, a versioned migration tool (the schema file only creates; it does not alter), and deployment. The product name is a placeholder.
