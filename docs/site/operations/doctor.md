# Checking an installation with `doctor`

`pnpm run cli doctor`, run from the repository root, answers one question: is this
installation wired up? It prints one line per check with the reason below it. It only
reads and reports: it writes no file, starts no program and repairs nothing.

```
[ok]   token
         DASHBOARD_TOKEN is set and has a usable shape
[FAIL] hooks installed
         Stop: no agenthropic hook in the user settings; install it with "node hooks/install.mjs --out <settings.json>" (docs/site/usage/hooks-installer.md)
```

## Before you run it

Run it in a shell that has the same environment as the server:

| Variable | Needed for |
|---|---|
| `DASHBOARD_TOKEN` | the token check, and asking the API for the hook deliveries |
| `DASHBOARD_PORT` | only when the server does not use the default port, 7341 |
| `DASHBOARD_DB_PATH` | only when the server does not use the default database path; a relative path is relative to `apps/server`, as it is for the server |
| `CLAUDE_CONFIG_DIR` | only when Claude Code's settings are not in `~/.claude` |

The background service keeps its own copy of these values in its launchd file. `doctor`
does not read that file. If the service was installed with another port or `--db`, set the
two variables to match.

## Exit code

| Code | Meaning |
|---|---|
| 0 | no check failed; there may be warnings |
| 1 | at least one check failed |
| 2 | the command line was not understood |

A warning means "look at this" or "this could not be checked". It is printed as `[warn]`
and does not change the exit code.

## The checks

| Check | What it reads | Fails when | Warns when |
|---|---|---|---|
| `token` | `DASHBOARD_TOKEN` | it is missing, or the server would refuse to start with it | |
| `hooks installed` | `settings.json` of Claude Code | the file is missing or not valid JSON, `disableAllHooks` is true, one of the four events has no agenthropic hook, or a hook posts to another port | a hook was written by an older installer, was edited by hand, or reads the token from another variable |
| `hooks delivered` | `/api/health` on `127.0.0.1` | the server does not answer, refuses the token, or refused every delivery | nothing has arrived since the server started, some deliveries were refused, or the API could not be asked |
| `hook runtimes` | every command hook in the same `settings.json`, and the directories in `PATH` | the program a hook starts does not exist or is not executable | the command starts with something that cannot be looked up |
| `file modes` | the mode bits of the database, its `-wal` and `-shm` files, the replay journal and the backups | another account has any access to one of them | the directory of the database is open to other accounts, or there is no database at the path |
| `transcript retention` | `cleanupPeriodDays` in the same `settings.json` | | Claude Code deletes transcripts sooner than recommended, or the value could not be read |

## Limits

- **Delivery counts start at zero with the server.** Right after a restart
  `hooks delivered` is a warning. Send a prompt in Claude Code and run the command again.
- **`PATH` is the one of your shell.** Claude Code started from another place can have a
  different one, so a program found here can still be missing there.
- **Only the user settings are read.** Hooks from a project's `.claude/settings.json`, from
  plugins or from managed settings are not looked at. If you installed the agenthropic
  hooks per project, `hooks installed` fails although they work; `hooks delivered` is then
  the check to go by.
- **The version of curl is not checked**, because that would mean running it. The hooks need
  curl 8.3.0 or newer: run `curl --version`.
- **Only the program is looked up**, not the script it is given.

## What it does with the token

The token is sent only to `127.0.0.1`, and redirects are refused. When Node is told to use
a proxy (`NODE_USE_ENV_PROXY=1` or `--use-env-proxy` in `NODE_OPTIONS`) the API is not
asked at all. The token is never printed, and a failed request is reported by its kind
only. A hook is named by the file name of its script, never by its command line, because a
command line can hold a credential.

## See also

- [Reading usage from the terminal](command-line.md): `today`, `sessions`, `top` and `limits`
- [Installing the hooks](../usage/hooks-installer.md)
- [Configuration](../usage/configuration.md)
- [Reading `/api/health`](troubleshooting.md#5-reading-apihealth)
- [Backup & restore](backup-restore.md)
