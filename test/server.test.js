const assert = require("node:assert/strict");
const { readdir } = require("node:fs/promises");
const { once } = require("node:events");
const path = require("node:path");
const test = require("node:test");
const OpenAI = require("openai");
const { createApp } = require("../server");

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const resumeFeedback = {
  resumeScore: 84,
  strengths: ["Clear headings", "Measured results", "Relevant training"],
  improvements: ["Add dates", "Quantify impact", "Use stronger verbs"],
  overallComments: "Tie the experience to your next role.",
};
const feedback = { ...resumeFeedback, jobMatchScore: null, missingKeywords: [] };

function makePdf(text = "Software engineer with five years of experience", size = 0) {
  const pages = Array.isArray(text) ? text : [text];
  const pageReferences = pages.map((_, index) => `${4 + 2 * index} 0 R`);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pageReferences.join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  pages.forEach((page, index) => {
    const content = page ? `BT /F1 12 Tf 14 TL 72 720 Td ${page.split("\n").map((line) =>
      `(${line}) Tj T*`).join("\n")} ET\n` : "";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + 2 * index} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    );
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  const length = objects.length + 1;
  const trailer = `xref\n0 ${length}\n0000000000 65535 f \n${offsets.map((offset) =>
    `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Root 1 0 R /Size ${length} >>\n`;
  const ending = `startxref\n${xrefOffset}\n%%EOF\n`;
  const padding = size ? "\n".repeat(size - pdf.length - trailer.length - ending.length) : "";
  return pdf + trailer + padding + ending;
}

function upload({
  content = makePdf(),
  name = "resume.pdf",
  type = "application/pdf",
  jobDescription,
} = {}) {
  const form = new FormData();
  form.append("resumeFile", new Blob([content], { type }), name);
  if (jobDescription !== undefined) form.append("jobDescription", jobDescription);
  return form;
}

function completion(value = resumeFeedback) {
  return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(value) } }] };
}

async function startServer(t, generate = () => completion(), options = {}) {
  const calls = [];
  const openai = {
    chat: {
      completions: {
        async create(request) {
          calls.push(request);
          return generate(request, calls.length);
        },
      },
    },
  };
  const app = createApp({ openai, ...options });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    calls,
    url,
    get: (path) => fetch(url + path),
    submit: (body, headers) => fetch(url + "/feedback", { method: "POST", body, headers }),
  };
}

async function assertError(response, status, message) {
  assert.equal(response.status, status);
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ["error"]);
  assert.match(body.error, message);
}

async function uploadDirectory() {
  try {
    return (await readdir(path.join(__dirname, "..", "uploads"))).sort();
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

test("extracts PDF text and returns structured resume feedback", async (t) => {
  const app = await startServer(t);
  const response = await app.submit(upload({ jobDescription: "   " }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { feedback });
  const [request] = app.calls;
  const { type, json_schema: format } = request.response_format;
  assert.equal(request.model, "gpt-5.4-mini");
  assert.equal(request.store, false);
  assert.equal(type, "json_schema");
  assert.equal(format.strict, true);
  assert.equal(format.schema.additionalProperties, false);
  assert.equal(format.schema.properties.jobMatchScore, undefined);
  assert.equal(format.schema.properties.strengths.minItems, 3);
  assert.equal(format.schema.properties.strengths.maxItems, 3);
  assert.deepEqual(JSON.parse(request.messages[1].content), {
    resume: "Software engineer with five years of experience",
  });
});

test("preserves job matching and missing keywords", async (t) => {
  const matchedFeedback = { ...feedback, jobMatchScore: 0, missingKeywords: ["TypeScript"] };
  const app = await startServer(t, () => completion(matchedFeedback));
  const response = await app.submit(upload({
    name: "Resume.PDF", type: "application/octet-stream", jobDescription: "  Seeking a TypeScript engineer. ",
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { feedback: matchedFeedback });
  const [request] = app.calls;
  assert.equal(request.response_format.json_schema.schema.properties.jobMatchScore.type, "integer");
  assert.equal(JSON.parse(request.messages[1].content).jobDescription, "Seeking a TypeScript engineer.");
});

test("accepts exactly 5 MB and rejects files one byte over", async (t) => {
  const app = await startServer(t);
  const response = await app.submit(upload({ content: makePdf("Resume text", MAX_FILE_SIZE) }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { feedback });
  await assertError(await app.submit(upload({ content: makePdf("Resume text", MAX_FILE_SIZE + 1) })), 413, /5 MB/);
  assert.equal(app.calls.length, 1);
});

test("rejects missing, mislabeled, malformed, and textless PDFs before calling OpenAI", async (t) => {
  const app = await startServer(t);
  const before = await uploadDirectory();
  await assertError(await app.submit(new FormData()), 400, /choose a PDF/);
  await assertError(await app.submit(upload({ name: "resume.txt" })), 415, /upload a PDF/);
  await assertError(await app.submit(upload({ content: "plain text" })), 415, /upload a PDF/);
  await assertError(await app.submit(upload({ content: "%PDF-1.4\ninvalid PDF contents" })), 422, /read this PDF/);
  await assertError(await app.submit(upload({ content: makePdf("") })), 422, /selectable text/);
  assert.equal(app.calls.length, 0);
  assert.deepEqual(await uploadDirectory(), before);
});

test("returns JSON for malformed multipart requests and repeated fields", async (t) => {
  const app = await startServer(t);
  await assertError(await app.submit("invalid", { "Content-Type": "multipart/form-data" }), 400, /one resume PDF/);
  const repeated = upload({ jobDescription: "First description" });
  repeated.append("jobDescription", "Second description");
  await assertError(await app.submit(repeated), 400, /one resume PDF/);
  await assertError(await app.submit("invalid", { "Content-Type": "text/plain" }), 400, /PDF upload form/);
  assert.equal(app.calls.length, 0);
});

test("rejects invalid structured output and handles provider refusals", async (t) => {
  const replies = [
    { choices: [{ finish_reason: "stop", message: { content: "Resume Score: 84" } }] },
    completion({ ...resumeFeedback, resumeScore: 101 }),
    completion({ ...resumeFeedback, strengths: ["Only one"] }),
    completion({ ...resumeFeedback, jobMatchScore: 25 }),
    { choices: [{ finish_reason: "stop", message: { refusal: "Private provider details" } }] },
  ];
  const app = await startServer(t, (_, index) => replies[index - 1]);
  for (let index = 0; index < replies.length - 1; index++) {
    await assertError(await app.submit(upload()), 502, /Could not generate/);
  }
  await assertError(await app.submit(upload()), 422, /declined this request/);
});

test("sanitizes upstream failures and leaves no temporary uploads after failure or success", async (t) => {
  const app = await startServer(t, (_, index) => {
    if (index === 1) throw Object.assign(new Error("Private provider details"), { status: 429 });
    if (index === 2) throw new OpenAI.APIConnectionTimeoutError();
    if (index === 3) throw new Error("Private provider details");
    return completion();
  });
  const before = await uploadDirectory();
  await assertError(await app.submit(upload()), 503, /service is busy/);
  await assertError(await app.submit(upload()), 504, /took too long/);
  await assertError(await app.submit(upload()), 502, /Could not generate/);
  const response = await app.submit(upload());
  assert.equal(response.status, 200);
  await response.json();
  assert.deepEqual(await uploadDirectory(), before);
});

test("rate limits before upload parsing and resets after one minute", async (t) => {
  let time = 1000;
  const app = await startServer(t, undefined, { now: () => time });
  for (let index = 0; index < 5; index++) {
    const response = await app.submit(upload());
    assert.equal(response.status, 200);
    await response.json();
  }

  const blocked = await app.submit("invalid multipart", {
    "Content-Type": "multipart/form-data",
    "X-Forwarded-For": "192.0.2.1",
    "CF-Connecting-IP": "192.0.2.2",
  });
  assert.equal(blocked.headers.get("Retry-After"), "60");
  await assertError(blocked, 429, /Too many requests/);
  assert.equal(app.calls.length, 5);

  time += 60_000;
  const accepted = await app.submit(upload());
  assert.equal(accepted.status, 200);
  await accepted.json();
  assert.equal(app.calls.length, 6);
});

test("enforces the process-wide limit across different client IPs", async (t) => {
  const { submit, calls } = await startServer(t, undefined, { now: () => 1000, onRender: true });
  for (let index = 1; index <= 60; index++) {
    await assertError(await submit(undefined, { "CF-Connecting-IP": `192.0.2.${index}` }), 400, /PDF upload form/);
  }

  const blocked = await submit(upload(), { "CF-Connecting-IP": "192.0.2.61" });
  assert.equal(blocked.headers.get("Retry-After"), "60");
  await assertError(blocked, 429, /Too many requests/);
  assert.equal(calls.length, 0);
});

test("groups Render IPv6 clients by subnet and ignores other forwarding headers", async (t) => {
  const { submit } = await startServer(t, undefined, { onRender: true });
  for (let index = 1; index <= 5; index++) {
    await assertError(await submit(undefined, { "CF-Connecting-IP": `2001:db8:1:2::${index}` }), 400, /PDF upload form/);
  }
  await assertError(await submit(undefined, {
    "CF-Connecting-IP": "2001:db8:1:2::6", "X-Forwarded-For": "192.0.2.1",
  }), 429, /Too many requests/);
  await assertError(await submit(undefined, { "CF-Connecting-IP": "2001:db8:1:3::1" }), 400, /PDF upload form/);
});

test("serves the app and health check without contacting OpenAI", async (t) => {
  const app = await startServer(t);
  const health = await app.get("/healthz");
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("cache-control"), "no-store");
  assert.deepEqual(await health.json(), { status: "ok" });
  const home = await app.get("/");
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("x-powered-by"), null);
  assert.equal(home.headers.get("x-content-type-options"), "nosniff");
  assert.match(home.headers.get("content-security-policy"), /connect-src 'self'/);
  assert.match(await home.text(), /sends the extracted text and any job\s+description to OpenAI/);
  assert.equal((await app.get("/server.js")).status, 404);
  assert.equal(app.calls.length, 0);
});

test("rejects cross-origin submissions and accepts the site's own origin", async (t) => {
  const app = await startServer(t);
  await assertError(await app.submit(upload(), { Origin: "https://example.org" }), 403, /ResumeCoach page/);
  assert.equal(app.calls.length, 0);
  const response = await app.submit(upload(), { Origin: app.url, "Sec-Fetch-Site": "same-origin" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  await response.json();
});

test("limits job description and extracted resume text before calling OpenAI", async (t) => {
  const app = await startServer(t);
  await assertError(await app.submit(upload({ jobDescription: "a".repeat(12 * 1024 + 1) })), 413, /job description is too long/);
  const page = Array(40).fill("Software development and testing ".repeat(2).trim()).join("\n");
  await assertError(await app.submit(upload({ content: makePdf(Array(12).fill(page)) })),
    422, /shorter resume PDF/);
  await assertError(await app.submit(upload({ content: makePdf(Array(21).fill("Resume text")) })),
    422, /shorter resume PDF/);
  assert.equal(app.calls.length, 0);
});

test("counts only OpenAI attempts toward the daily limit and resets at UTC midnight", async (t) => {
  let time = Date.UTC(2026, 0, 1, 23, 59, 30);
  const app = await startServer(t, () => { throw new Error("provider unavailable"); }, { now: () => time, dailyLimit: 1 });
  await assertError(await app.submit(new FormData()), 400, /choose a PDF/);
  await assertError(await app.submit(upload()), 502, /Could not generate/);
  const blocked = await app.submit(upload());
  assert.equal(blocked.headers.get("Retry-After"), "30");
  await assertError(blocked, 429, /daily analysis limit/);
  assert.equal(app.calls.length, 1);
  time += 30_000;
  await assertError(await app.submit(upload()), 502, /Could not generate/);
  assert.equal(app.calls.length, 2);
});

test("limits concurrent analyses and releases the slots after requests complete", async (t) => {
  const admitted = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const app = await startServer(t, async (_, index) => {
    if (index === 2) admitted.resolve();
    await finish.promise;
    return completion();
  });
  const requests = [app.submit(upload()), app.submit(upload())];
  try {
    await Promise.race([
      admitted.promise,
      ...requests.map((request) => request.then((response) => assert.fail(`Unexpected response ${response.status}`))),
    ]);
    await assertError(await app.submit(upload()), 429, /analysis is busy/);
  } finally {
    finish.resolve();
  }
  for (const response of await Promise.all(requests)) {
    assert.equal(response.status, 200);
    await response.json();
  }
  const retry = await app.submit(upload());
  assert.equal(retry.status, 200);
  await retry.json();
});
