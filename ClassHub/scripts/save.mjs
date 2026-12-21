import { spawnSync } from "node:child_process";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";

const run = (command, args) => {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: false,
  });

  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }

  return result.status ?? 1;
};

const stagedFiles = spawnSync("git", ["diff", "--cached", "--quiet"]);

if (stagedFiles.status === 0) {
  console.error("Keine Dateien zum Commit vorgemerkt.");
  console.error("Verwende zuerst: git add <dateien>");
  process.exit(1);
}

if (stagedFiles.status !== 1) {
  console.error("Git-Status konnte nicht geprüft werden.");
  process.exit(1);
}

console.log("\n===== CLASSHUB QUALITY CHECK =====\n");

if (run("npm", ["run", "go"]) !== 0) {
  console.error("\nPrüfung fehlgeschlagen. Kein Commit erstellt.");
  process.exit(1);
}

const rl = readline.createInterface({ input: stdin, output: stdout });

try {
  const message = (await rl.question("\nCommit-Nachricht: ")).trim();

  if (!message) {
    console.error("Leere Commit-Nachricht. Abgebrochen.");
    process.exitCode = 1;
  } else {
    console.log("\n===== GIT COMMIT =====\n");

    if (run("git", ["commit", "-m", message]) !== 0) {
      console.error("Commit fehlgeschlagen.");
      process.exitCode = 1;
    } else {
      console.log("\nCommit erfolgreich erstellt. Es wurde nichts gepusht.");
    }
  }
} finally {
  rl.close();
}
