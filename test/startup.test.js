const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const net = require("node:net");
const path = require("node:path");
const test = require("node:test");

test("the production entry point boots on the supplied PORT without contacting OpenAI", async (t) => {
  const listener = net.createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));

  const child = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."),
    env: {
      ...process.env,
      NODE_ENV: "production",
      RENDER: "true",
      PORT: String(port),
      MAX_DAILY_ANALYSES: "5",
      OPENAI_API_KEY: "test-placeholder-key",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = once(child, "exit");
  t.after(async () => {
    child.kill();
    await exited;
  });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  const [output] = await Promise.race([
    once(child.stdout, "data", { signal: AbortSignal.timeout(8000) }),
    exited.then(() => assert.fail(`Server exited before listening. ${stderr}`)),
  ]);
  assert.match(output.toString(), new RegExp(`Server listening on port ${port}`));
  const response = await fetch(`http://127.0.0.1:${port}/healthz`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});
