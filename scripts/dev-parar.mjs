// Para o `next dev` DESTA pasta e tira o cache do Turbopack (`.next/dev`).
//
// Existe porque um `next dev` que atravessa um resumo de contexto deixa de ser
// "processo que o agente subiu nesta conversa", e a permissão automática passa
// a negar o `taskkill`: o servidor fica velho, o cache corrompe, e o usuário
// precisa entrar no meio (03/12/2026). Com este comando liberado em
// `.claude/settings.json`, o agente religa sozinho sem ganhar licença para
// matar processo qualquer.
//
// Só encerra processo `node` cuja linha de comando aponta para o `next` desta
// pasta. Nunca toca em outro Node (WhatsApp, CRM, outro
// projeto). `--so-listar` mostra o que encerraria e não faz nada.
import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const soListar = process.argv.includes("--so-listar");
const normal = (s) => s.toLowerCase().replaceAll("/", "\\").replaceAll("\\\\", "\\");
const pasta = normal(raiz);

function processosNode() {
  if (process.platform !== "win32") {
    const saida = execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8" });
    return saida
      .split("\n")
      .map((l) => l.trim().match(/^(\d+)\s+(.*)$/))
      .filter(Boolean)
      .map((m) => ({ pid: Number(m[1]), linha: m[2] }));
  }
  const comando =
    "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ForEach-Object { \"$($_.ProcessId)|$($_.CommandLine)\" }";
  const saida = execFileSync("powershell.exe", ["-NoProfile", "-Command", comando], { encoding: "utf8" });
  return saida
    .split(/\r?\n/)
    .map((l) => l.match(/^(\d+)\|(.*)$/))
    .filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), linha: m[2] }));
}

// O pai chega como `node_modules\.bin\..\next\dist\bin\next dev`, e o filho como
// `node_modules\next\dist\server\lib\start-server.js`: os dois têm a pasta e `\next\dist\`.
const ehDestaPasta = (linha) => {
  const l = normal(linha);
  return l.includes(pasta) && l.includes("\\next\\dist\\");
};
const alvos = processosNode().filter((p) => p.pid !== process.pid && ehDestaPasta(p.linha));

if (alvos.length === 0) {
  console.log("Nenhum next dev desta pasta está rodando.");
} else {
  for (const p of alvos) {
    console.log(`${soListar ? "Encerraria" : "Encerrando"} PID ${p.pid}: ${p.linha.slice(0, 160)}`);
    if (soListar) continue;
    try {
      if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" });
      else process.kill(p.pid, "SIGKILL");
    } catch {
      // Já tinha saído junto com o pai (o /T derruba a árvore): nada a fazer.
    }
  }
}

const cache = join(raiz, ".next", "dev");
if (!existsSync(cache)) {
  console.log("Sem cache .next/dev para tirar.");
} else if (soListar) {
  console.log("Apagaria o cache .next/dev.");
} else {
  const sobrou = processosNode().filter((p) => p.pid !== process.pid && ehDestaPasta(p.linha));
  if (sobrou.length > 0) {
    console.error(`O cache fica: ainda há next dev desta pasta rodando (PID ${sobrou.map((p) => p.pid).join(", ")}).`);
    process.exit(1);
  }
  rmSync(cache, { recursive: true, force: true });
  console.log("Cache .next/dev apagado.");
}
console.log('Para religar: NODE_OPTIONS="--max-old-space-size=4096" npx next dev --disable-source-maps');
