import { msg } from "gt-react";

/** What a step does. `help` is a wait for a subagent or an advisor. */
export type WorkKind = "write" | "run" | "use" | "help" | "read" | "look" | "search" | "think";

/** A name out of the work itself, or words of the app's own, which are translated. */
export type WorkObject = { readonly name: string } | { readonly words: string };

export type Work = { readonly kind: WorkKind; readonly object: WorkObject | null };

const words = (kind: WorkKind, text: string): Work => ({ kind, object: { words: text } });
const named = (kind: WorkKind, name: string): Work => ({ kind, object: { name } });

const setOf = (list: string): ReadonlySet<string> => new Set(list.split(" "));

const READS = setOf(
  "cat ls grep rg find head tail wc stat file tree du df jq ps lsof sips sqlite3 diff cmp which pgrep top uptime less awk sort uniq cut identify ffprobe exiftool pdftotext plutil ugrep strings dig nslookup paste tr column base64 xxd shasum md5 open rev tac nl od",
);
const WRITES = setOf("cp mv rm mkdir touch tee rsync ln chmod apply_patch install");
/** Say nothing about the work. */
const SILENT = setOf(
  "cd export set setopt source . echo print printf date sleep true local done fi for unset trap wait exit return continue break umask [ [[ read kill",
);
/** Stand before the program that does the work. */
const BEFORE = setOf(
  "then do if while until else time timeout nice command exec ( { } ) ! sudo env xargs -n -1 -I",
);
const INTERPRETERS = setOf("python python3 python3.13 node zsh bash sh nice");
const GIT_READS = setOf("status log diff show ls-files branch rev-parse ls-remote blame cat-file");
const GIT_WRITES = setOf("add commit push merge checkout rebase apply worktree tag");

const GIT_WORK: Readonly<Record<string, Work>> = {
  commit: words("write", msg("a commit")),
  add: words("write", msg("a commit")),
  push: words("write", msg("to GitHub")),
  merge: words("write", msg("a merge")),
  fetch: words("read", msg("from GitHub")),
  pull: words("read", msg("from GitHub")),
  diff: words("read", msg("the changes")),
  status: words("read", msg("the changes")),
  grep: words("search", msg("the files")),
};

const DATABASE = msg("the database");
const THE_DATABASE = words("read", DATABASE);

const PROGRAM_WORK: ReadonlyArray<readonly [ReadonlySet<string>, Work]> = [
  [setOf("ls find tree du df stat"), words("read", msg("a folder"))],
  [setOf("grep rg ugrep"), words("search", msg("the files"))],
  [setOf("ps lsof top uptime pgrep pkill"), words("read", msg("what is running"))],
  [setOf("sqlite3 psql"), THE_DATABASE],
  [setOf("mkdir rm cp mv rsync chmod touch ln"), words("write", msg("files"))],
  [setOf("curl wget"), words("read", msg("a web address"))],
  [setOf("gh"), words("read", msg("GitHub"))],
  [setOf("ssh scp"), words("run", msg("on the server"))],
  [setOf("vp vitest pytest playwright"), words("run", msg("the tests"))],
  [setOf("pnpm npm npx next"), words("run", msg("the build"))],
];

const A_FILE = msg("a file");
const A_SCRIPT = msg("a script");
const GIT_HISTORY = msg("git history");
const FILE_READERS = setOf("cat sed head tail awk wc jq cut sort");
const SCRIPT_RUNNERS = /^(python[\d.]*|node|bash|zsh|sh|a|osascript|perl|ruby|don|break|sql)$/;

export const fileNameOf = (path: string): string =>
  path
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .at(-1) || path;

const LONGEST_COMMAND = 40_000;
const HEREDOC = /<<-?\s*'?"?(\w+)'?"?[\s\S]*?(\n\1\b|$)/g;
const QUOTED = /'[^']*'|"[^"]*"|\$\([^)]*\)|\d?>&?\s*\S+/g;
const WRITES_FILE = /Path\(['"]([^'"]+)['"]\)|open\(['"]([^'"]+)['"],\s*['"]w/g;
const isPath = (word: string) => /[\w-]\.\w{1,5}$|\//.test(word) && !/[$*{}'"<>]|^\d/.test(word);

/** The file a command writes with `cat >` or out of a script it carries. */
function writtenFile(command: string): string | null {
  const [, file] = /cat\s*>+\s*([^\s<&;|]+)/.exec(command) ?? [];
  if (file !== undefined && !/\n(python|node|bash|zsh|sh) /.test(command)) return file;
  const isScript = /python[\d.]*\s+-(I\s+-)?\s*<<|<<'?"?(EOF|E|PY)/.test(command);
  if (!isScript || !/write_text|\.write\(|['"]w['"]\)/.test(command)) return null;
  const last = [...command.matchAll(WRITES_FILE)].at(-1);
  return last?.[1] ?? last?.[2] ?? null;
}

function partWork(part: string): Work | null {
  const all = part.trim().split(/\s+/);
  const start = all.findIndex((word) => !BEFORE.has(word) && !/^(\w+=|\d+[smh]?$)/.test(word));
  const [first, ...rest] = start < 0 ? [] : all.slice(start);
  if (!first || SILENT.has(first)) return null;
  const program = fileNameOf(first);
  if (!/^[\w.@+-]+$/.test(program)) return null;
  const args = rest.filter((word) => !word.startsWith("-"));
  // `git -C <folder> status` names its folder first.
  if (program === "git")
    return gitWork(
      rest.find((word, at) => !/^-/.test(word) && !/^-[Cc]$/.test(rest[at - 1] ?? "")),
    );
  const path = args.find(isPath);
  if (READS.has(program) || (program === "sed" && !rest.includes("-i")))
    return programWork("read", program, path);
  if (WRITES.has(program) || program === "sed") return programWork("write", program, path);
  return programWork("run", program, INTERPRETERS.has(program) ? path : undefined, args);
}

function gitWork(command: string | undefined): Work {
  if (command === undefined) return words("read", GIT_HISTORY);
  const known = GIT_WORK[command];
  if (known !== undefined) return known;
  if (GIT_READS.has(command)) return words("read", GIT_HISTORY);
  return named(GIT_WRITES.has(command) ? "write" : "run", `git ${command}`);
}

function programWork(
  kind: WorkKind,
  program: string,
  path?: string,
  args: ReadonlyArray<string> = [],
): Work {
  const file = path === undefined ? null : fileNameOf(path);
  // A file's name says more than the program that opened it, but a folder's does not.
  if (file !== null && /\.\w{1,5}$/.test(file) && file.length <= 34) return named(kind, file);
  if (/^(vp|tsc|oxlint|eslint)$/.test(program) && !args.includes("test") && !args.includes("build"))
    return words("run", msg("the checks"));
  if (args[0] === "build" || args[1] === "build") return words("run", msg("the build"));
  const known = PROGRAM_WORK.find(([programs]) => programs.has(program));
  if (known) return known[1];
  if (/^\S+ test/.test([program, ...args].join(" "))) return words("run", msg("the tests"));
  if (SCRIPT_RUNNERS.test(program) || !/^[A-Za-z]/.test(program)) return words(kind, A_SCRIPT);
  if (FILE_READERS.has(program)) return words(kind, A_FILE);
  if (program === "codex" || program === "claude")
    return named("help", program === "codex" ? "Codex" : "Claude");
  return named(kind, program);
}

/** Codex hands every command to a shell as one quoted text. */
function withoutShell(command: string): string {
  const [, quote, inner] =
    /^\s*\S*\b(?:ba|z|da)?sh\s+-\w*c\s+(['"])([\s\S]*)\1\s*$/.exec(command) ?? [];
  if (inner === undefined) return command;
  return quote === '"' ? inner.replace(/\\(["\\$`])/g, "$1") : inner;
}

/** What a shell command does, by its first program that is not only looking around. */
export function commandWork(command: string): Work {
  const text = withoutShell(command.slice(0, LONGEST_COMMAND));
  const written = writtenFile(text);
  if (written !== null)
    return written.includes("$") ? words("write", A_FILE) : named("write", fileNameOf(written));
  let found: Work | null = null;
  for (const part of text
    .replace(HEREDOC, " ")
    .replace(QUOTED, " ")
    .split(/&&|\|\||;|\n|\|/)) {
    const work = partWork(part);
    if (work === null) continue;
    const isLooking = found === null || found.kind === "read" || found.kind === "search";
    if (found === null || (isLooking && work.kind !== "read" && work.kind !== "search"))
      found = work;
    if (work.kind === "run" || work.kind === "help") break;
  }
  // What is asked of a database stands in quotes, which say nothing above.
  if (found === THE_DATABASE && /\b(insert|update|delete|create|alter|drop)\b/i.test(text))
    return words("write", DATABASE);
  return found ?? words("run", A_SCRIPT);
}
