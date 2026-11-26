const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");

const script = readFileSync(path.join(__dirname, "..", "public", "script.js"), "utf8");
const markup = '<img src=x onerror="alert(1)"><script>alert(1)</script>';

function setupFrontend(fetch) {
  const nodes = new Map();
  const intervals = new Set();
  const timeouts = new Set();

  function createElement(tagName) {
    const classes = new Set();
    const events = new Map();
    return {
      tagName,
      childNodes: [],
      style: {},
      classList: {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
        contains: (name) => classes.has(name),
        toggle(name, show) {
          if (show) classes.add(name);
          else classes.delete(name);
        },
      },
      get textContent() {
        return this.text ?? this.childNodes.map((child) => child.textContent).join("");
      },
      set textContent(value) {
        this.text = value;
        this.childNodes = [];
      },
      set innerHTML(_) {
        assert.fail("Feedback must never be inserted as HTML");
      },
      append(...children) {
        this.childNodes.push(...children);
      },
      replaceChildren(...children) {
        this.childNodes = children;
        this.text = undefined;
      },
      cloneNode() {
        return this;
      },
      addEventListener: (name, handler) => events.set(name, handler),
      fire: (name) => events.get(name)({ preventDefault() {} }),
      scrollIntoView() {},
    };
  }

  function getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, createElement("div"));
    return nodes.get(id);
  }

  const fileInput = getElementById("resumeFile");
  fileInput.files = [{ name: "resume.pdf", size: 1024 }];
  const jobDescription = getElementById("jobDescription");
  jobDescription.value = "A job description";
  const form = getElementById("resumeForm");
  form.reset = () => {
    fileInput.files = [];
    jobDescription.value = "";
  };
  for (const id of ["formError", "loadingSection", "feedbackSection"]) {
    getElementById(id).classList.add("hidden");
  }

  runInNewContext(script, {
    document: { getElementById, createElement, addEventListener: (_, handler) => handler() },
    fetch,
    FormData: class {
      append() {}
    },
    AbortController,
    setInterval: (callback) => intervals.add(callback) && callback,
    clearInterval: (callback) => intervals.delete(callback),
    setTimeout: (callback) => timeouts.add(callback) && callback,
    clearTimeout: (callback) => timeouts.delete(callback),
  });

  return { element: getElementById, submit: () => form.fire("submit"), intervals, timeouts };
}

test("renders model feedback as text, including HTML-like strings in every text field", async () => {
  const feedback = {
    resumeScore: 85,
    jobMatchScore: 0,
    strengths: [markup, "Second", "Third"],
    improvements: [markup, "Second", "Third"],
    overallComments: markup,
    missingKeywords: [markup],
  };
  const { element, submit, intervals, timeouts } = setupFrontend(async () => ({
    ok: true,
    json: async () => ({ feedback }),
  }));

  await submit();
  assert.equal(element("feedbackSection").classList.contains("hidden"), false);
  assert.equal(element("score").childNodes[1].textContent, "85 / 100");
  const matchBar = element("matchScore").childNodes[1];
  assert.equal(matchBar.childNodes[0].childNodes[0].style.width, "0%");
  assert.equal(matchBar.childNodes[2].textContent, `Missing keywords or skills: ${markup}`);
  for (const id of ["strengths", "improvements"]) {
    const item = element(id).childNodes[1].childNodes[0];
    assert.equal(item.tagName, "li");
    assert.equal(item.textContent, markup);
    assert.equal(item.childNodes.length, 0);
  }
  assert.equal(element("comments").childNodes[1].textContent, markup);
  assert.equal(element("comments").childNodes[1].childNodes.length, 0);
  assert.equal(intervals.size + timeouts.size, 0);
});

test("shows safe API errors and preserves inputs for retry", async () => {
  const { element, submit, intervals, timeouts } = setupFrontend(async () => ({
    ok: false,
    status: 429,
    json: async () => ({ error: markup }),
  }));
  await submit();
  assert.equal(element("formError").textContent, markup);
  assert.equal(element("formError").childNodes.length, 0);
  assert.equal(element("formError").classList.contains("hidden"), false);
  assert.equal(element("uploadSection").classList.contains("hidden"), false);
  assert.equal(element("loadingSection").classList.contains("hidden"), true);
  assert.equal(element("submitBtn").disabled, false);
  assert.equal(element("resumeFile").files[0].name, "resume.pdf");
  assert.equal(element("jobDescription").value, "A job description");
  assert.equal(intervals.size + timeouts.size, 0);
});

test("handles invalid responses, network failures, and timeouts", async () => {
  const responses = [
    async () => ({ ok: true, json: async () => { throw new SyntaxError(); } }),
    async () => { throw new TypeError("Connection failure"); },
    (_, { signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  ];
  const { element, submit, timeouts } = setupFrontend((...args) => responses.shift()(...args));
  await submit();
  assert.match(element("formError").textContent, /unexpected feedback/);
  await submit();
  assert.match(element("formError").textContent, /Check your connection/);
  const pending = submit();
  for (const timeout of timeouts) timeout();
  await pending;
  assert.match(element("formError").textContent, /took too long/);
  assert.equal(element("submitBtn").disabled, false);
});

test("validates the file size before sending a request", async () => {
  let requests = 0;
  const { element, submit } = setupFrontend(async () => { requests++; });
  element("resumeFile").files[0].size = 5 * 1024 * 1024 + 1;
  await submit();
  assert.match(element("formError").textContent, /5 MB or smaller/);
  assert.equal(requests, 0);
});
