# 3475 Tundra Arm League

A roster and leaderboard management site for state **3475** in *Whiteout Survival*.
It tracks Troops Power for five alliances and manages battle rosters for two event modes:

- **Tundra Arm League (TAL)**: Legion 1 and Legion 2 (max 30 Battle, max 20 Substitute).
- **Frostdragon Tyrant (FDT)**: a single Battle Group with two or three alliance groups (Alliance A, B and optional C, max 60 players each) and no substitutes.

Live: <https://tal.3475.web.id>

---

## Features

| Area | Feature |
|---|---|
| **Leaderboard** | Troops Power per alliance (ARX, IDN, VNX, ZXC, CAT) with search, sorting and pagination |
| **State Tracker** | Browse State summaries and details, compare State rankings, and search player profiles by numeric Chief/Game ID |
| **Player profile** | Load player details and recorded Heroes through the server-side Supabase lookup function; hero portraits use the API image first with Calc-compatible fallback assets |
| **Players** | Add, edit and delete players (nickname, Game ID, power, preferred time) |
| **Legion roster** | Assign players to Legion 1 / 2 as Battle or Substitute, plus legion match schedules |
| **FDT roster** | Assign players to the FDT roster with per-player tasks (Rally Captain, Tyrant Candidate, Capital Reinforcer, Capital Defense, Spire Life/Shield/Dragonbane/Blade, Dragonite Collector, Alliance A/B) |
| **Bulk Assign / Bulk Remove** | Select many players at once to add to or remove from a roster. In FDT, tasks can be added to or replaced on all selected players |
| **FDT tools** | Auto-assign Dragonite Collectors, roster summary, Battlefield schedule (UTC) with countdown, deadline, roster lock, admin phase checklist, FDT Guide |
| **Homepage schedule** | In Frostdragon mode, the homepage Set Schedule uses the same Battlefield Open date/time (UTC) setting as the FDT roster; other themes retain the regular legion schedule |
| **Automatic updates** | Service worker checks for updated app files on page load and when the tab returns online/focus; new worker versions activate and reload the page once |
| **Image caching** | Cache-first image cache for same-origin and external image URLs (including hero/CDN assets); once an image is cached, repeat visits reuse it without downloading it again, and cached images remain available offline |
| **Roster Chart** | Interactive chart and downloadable PNG of the FDT roster, with *Live Edit* directly on the chart |
| **Export** | CSV export of the roster |
| **Redeem Code** | Gift code redeem popup (uses a Supabase edge function shared with the 3475.web.id site) |
| **President Panel** | Global Battle Theme switch (Tundra / Frostdragon) and staff account management |
| **Visuals** | Opening animation and snow effect |

## Access control

Login uses Supabase Auth. Staff usernames are stored as emails in the form `<username>@3475-staff.internal`.

| Account | Access |
|---|---|
| `demon` (President) | Full access plus staff account management |
| Any other account not listed below | Full access (`full` scope) |
| `arx`, `idn`, `vnx`, `zxc`, `cat` | Edit players of their own alliance only |
| `tal` | Manage the Legion 1 and Legion 2 rosters |
| `member` | **View only**: can see Game ID and power, cannot change anything |

Roles are defined in `STAFF_ROLES` in `core.js`. The view-only restriction is also enforced in the database through RLS (`supabase_viewer_readonly.sql`), so it cannot be bypassed from devtools.

## Tech stack

- Plain HTML, CSS and JavaScript (no framework, no build step)
- [Supabase](https://supabase.com) (Postgres, Auth, Edge Functions) through `@supabase/supabase-js@2` loaded from a CDN
- Static hosting with a custom domain (see `CNAME`)

## Project structure

```
index.html            Single page + all modals
style.css             All styling
core.js               Supabase client, auth, roles, shared UI helpers, initialization
navigation.js         Alliance / legion navigation
leaderboard.js        Data loading, search, sorting, pagination, table rendering
statetracker.js       State Tracker, player ID lookup, player profile and Heroes UI
player.js             Add / edit / delete players
legion.js             Assign, roles, Bulk Assign, Bulk Remove
frostdragon.js        FDT tools: tasks, summary, chart, schedule, lock
schedule.js           Legion schedules
export.js             CSV export
footer.js             Footer settings and live clock
president-panel.js    President dashboard, global Battle Theme, getRoleField()
redeem.js             Gift code redeem popup
effects.js            Opening animation and snow effect
supabase_*.sql        Database migrations (see below)
fdt_alliance_AB_list.md  FDT roster list for Alliance A and B
MODULES.md            Module architecture notes
```

Script load order is defined in `index.html` (`frostdragon.js` loads last). When you change a JS or CSS file, bump the `?v=` number on its tag. The service worker is versioned in `sw.js` and registered from `index.html`; bump both the `SW_VERSION` value and the `sw.js?v=` URL when changing its caching behavior. The worker checks for updates automatically, uses network-first requests for same-origin static assets (with a cache fallback when offline), and fetches page navigations from the network first. Image requests use a separate persistent cache named `tal-images-v1` and a cache-first strategy across origins, including opaque cross-origin image responses. This image cache is intentionally retained when the app-shell service-worker version changes; the browser may still evict cached data under storage pressure. To publish a changed image at the same URL, use a new versioned URL or clear the site's stored image cache.

## Supabase API sync

The server-side Whiteout Stats API sync is maintained in `supabase/`:

- `supabase/functions/wos-stats-sync/` — daily State 3475 + alliance roster refresh and Heroes queue creation.
- `supabase/functions/wos-stats-sync-worker/` — background queue processor for player and Heroes snapshots.
- `supabase/config.toml` — Supabase project and Edge Function deployment configuration.
- `supabase/README.md` — live pg_cron schedule, secret requirements, deployment, and verification notes.
- `supabase/README.md` — deployment, required secrets, schedule, and verification instructions.

The daily schedule is `0 0 * * *` UTC (07:00 WIB). The worker runs every minute. Function source is version-controlled here; credentials remain in Supabase Function Secrets and Vault. See [Supabase sync documentation](supabase/README.md) before deploying or changing schedules.

## Data model

Two tables are used:

**`troops_power`**: one shared player pool for both themes.

| Column | Description |
|---|---|
| `id`, `alliance`, `nickname`, `game_id`, `troops_power`, `preferred_time` | Basic player data |
| `legion`, `legion_role` | TAL roster (`Legion 1`/`Legion 2`, `Battle`/`Substitute`) |
| `frostdragon_role` | FDT roster (`Battle` or `null`) |
| `frostdragon_task` | FDT tasks as comma-separated text, e.g. `Rally Captain, Alliance A` |

**`footer_settings`**: a single site-wide settings row (`id = 'main'`): footer, schedule, `battle_theme`, `frostdragon_battlefield_open_utc`, `frostdragon_roster_deadline_utc`, `frostdragon_roster_locked`, `frostdragon_checklist`.

TAL and FDT rosters live in separate columns so they never overwrite each other. Use `getRoleField()` (`president-panel.js`) to pick the role column for the active theme. See [MODULES.md](MODULES.md) for details.

## Setup

### 1. Supabase

1. Create a Supabase project with the `troops_power` and `footer_settings` tables.
2. Run the migrations in the **SQL Editor**, once each, in this order:

   | File | Purpose |
   |---|---|
   | `supabase_frostdragon_column.sql` | FDT columns on `troops_power` and FDT settings on `footer_settings` |
   | `supabase_frostdragon_checklist.sql` | FDT admin phase checklist |
   | `supabase_global_battle_theme.sql` | `battle_theme` column (`tundra` / `frostdragon`) |
   | `supabase_staff_accounts.sql` | Staff account management functions (President only) |
   | `supabase_viewer_readonly.sql` | RLS policies making the `member` account view-only |

3. Create users under **Authentication → Users** using the email format `<username>@3475-staff.internal` (e.g. `demon`, `arx`, `member`).

### 2. Client configuration

In `core.js`, set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the values from your Supabase project. The anon key is public by design; data security relies on RLS.

### 3. Run locally

No build is needed. Serve the folder with any static server and open it in a browser:

```bash
npx serve .
# or
python3 -m http.server 8000
```

### 4. Publish

Upload the whole folder to the configured static host. The `CNAME` file holds the custom domain `tal.3475.web.id`. No build step is required. After publishing, open the site while online; the service worker checks for the latest version and refreshes the page when a new worker takes control.

## FDT workflow (short)

1. The President switches the theme to **Frostdragon** in the President Panel.
2. Admins add players to the FDT roster (one at a time with **Assign Player**, or many at once with **Bulk Assign**).
3. Set each player's group (Alliance A/B) and tasks; use **Auto-assign Dragonite** if needed.
4. Review the summary and **View as Chart**, then export CSV or download the chart image.
5. Set **Battlefield Open** and the roster deadline. The homepage **Set Schedule** in Frostdragon mode shares this same Battlefield Open value, so both locations stay synchronized.
6. Lock the roster when final.

Roster rules in use: (per alliance group, applied by **Auto-assign Strategy** and **Import Can Join**) Rally Captain = top 6, one Tyrant Candidate overall; 8 lowest = Dragonite Collectors; Capital Reinforcer/Defense need at least 3,300 power (collectors excepted); each Spire has 6 players per alliance including 1 Rally Lead; max 60 players per alliance.

## Reset FDT tasks (SQL)

Clear all FDT player tasks (the `Battle` role is left unchanged):

```sql
update public.troops_power
set frostdragon_task = null
where frostdragon_task is not null and frostdragon_task <> '';
```

To keep Alliance A/B and remove only role tasks, rebuild the value keeping just those two entries (see `FDT_ALLIANCE_TASKS` in `frostdragon.js`).

## Security notes

- Never put a `service_role` key in client code. Only the anon key belongs in `core.js`.
- Enforce important restrictions (view-only, account management) in the database/RLS, not only in the UI.
- Player Game IDs and power are only visible after login.

## License

Internal project for the state 3475 community. Whiteout Survival is owned by Century Games; this project is not affiliated with them.
