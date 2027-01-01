/** The colours are the website's (apps/web/src/app/globals.css). */
export const STYLE = `
:root {
  color-scheme: light dark;
  --background: #f3f3f3; --card: #fdfdfd; --text: #1a1a1a; --quiet: #5d5d5d; --line: #e0e0e0;
  --button: #1a1a1a; --on-button: #fdfdfd; --bad: #b42318;
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: #151515; --card: #212121; --text: #f0f0f0; --quiet: #a0a0a0; --line: #333;
    --button: #f0f0f0; --on-button: #151515; --bad: #f9877d;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--background); color: var(--text); font: 16px/1.5 system-ui, sans-serif; }
header, main { max-width: 680px; margin: 0 auto; padding: 16px 20px; }
header { display: flex; justify-content: space-between; align-items: center; }
header a { font-weight: 600; text-decoration: none; }
main { padding-bottom: 64px; }
a { color: inherit; }
h1 { margin: 16px 0 4px; font-size: 26px; line-height: 1.25; overflow-wrap: anywhere; }
h2 { margin: 36px 0 8px; font-size: 18px; }
p { margin: 4px 0 12px; }
.back { margin: 8px 0 0; }
.back a { text-decoration: none; }
.back a::before { content: "\\2039\\00a0"; }
.quiet { color: var(--quiet); }
.bad { color: var(--bad); }
.state { display: inline-block; margin: 8px 8px 8px 0; padding: 3px 10px; border: 1px solid var(--quiet); border-radius: 6px; font-weight: 600; }
.state.done, .state.over { padding: 4px 0; border: 0; }
.state.over { color: var(--quiet); }
.state + .rows { margin-top: 12px; }
.rows .state { margin: 6px 0; }
.rows .state.done, .rows .state.over { margin: 0; }
.state.done::before { content: "\\2713\\00a0"; }
.state.locked { background: var(--button); border-color: var(--button); color: var(--on-button); }
.stop, .ask { margin: 24px 0; padding: 4px 20px 20px; background: var(--card); border-radius: 10px; }
.stop { border: 2px solid var(--bad); }
.stop h2, .ask h2 { margin-top: 16px; }
.rows { list-style: none; margin: 0; padding: 0 16px; background: var(--card); border-radius: 10px; }
.rows + p { margin-top: 16px; }
.rows + .rows { margin-top: 16px; }
.rows > li { padding: 12px 0; overflow-wrap: anywhere; }
.rows > li + li { border-top: 1px solid var(--line); }
.rows > li > span, .rows > li > a > span { display: block; color: var(--quiet); font-size: 14px; }
.rows > li span strong { color: var(--text); }
.rows > li span strong.bad { color: var(--bad); }
.rows > li > a { display: block; margin: -12px -16px; padding: 12px 40px 12px 16px; text-decoration: none; position: relative; }
.rows > li > a::after {
  content: ""; position: absolute; right: 18px; top: 50%; width: 7px; height: 7px;
  border: solid var(--quiet); border-width: 1.5px 1.5px 0 0; transform: translateY(-50%) rotate(45deg);
}
form { margin: 0; }
label { display: block; margin: 16px 0; font-weight: 500; }
label input:not([type=radio], [type=checkbox]), textarea {
  display: block; width: 100%; margin-top: 6px; padding: 10px 12px; font: inherit; font-weight: 400;
  color: inherit; background: var(--card); border: 1px solid var(--quiet); border-radius: 8px;
}
fieldset { margin: 16px 0; padding: 0; border: 0; }
legend { padding: 0; font-weight: 500; }
fieldset label { display: flex; gap: 10px; align-items: baseline; margin: 10px 0; font-weight: 400; overflow-wrap: anywhere; }
button { padding: 10px 18px; font: inherit; font-weight: 600; border: 1px solid var(--quiet); border-radius: 999px; background: none; color: inherit; cursor: pointer; }
a.main { display: inline-block; margin: 12px 0; padding: 10px 18px; border: 1px solid; border-radius: 999px; font-weight: 600; text-decoration: none; }
button.main, a.main { background: var(--button); border-color: var(--button); color: var(--on-button); }
button:disabled { opacity: .5; cursor: default; }
header button { padding: 6px 0; border: 0; font-weight: 400; }
details { border-top: 1px solid var(--line); }
details:last-of-type { border-bottom: 1px solid var(--line); }
form + details, p + details, .rows + details { margin-top: 24px; }
details details { margin-left: 18px; }
details > details:last-of-type, main > details:last-of-type { border-bottom: 0; }
.rows details { margin: 0; border: 0; }
.rows .rows { margin-top: 12px; padding: 0; background: none; }
.rows summary { padding-bottom: 0; }
.rows details form { margin: 12px 0 8px; }
form + .apart, p + .apart, .rows + .apart { margin-top: 24px; }
.stop details:last-of-type { border-bottom: 0; }
summary { padding: 14px 0 14px 18px; text-indent: -18px; cursor: pointer; }
details > form, details > .rows, details > p { margin-bottom: 20px; }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
`;

/** Runs on the two pages that ask for a passkey. Everything else works without a script. */
export const SCRIPT = `
const button = document.querySelector("button[data-passkey]");
const problem = document.querySelector("[role=alert]");

async function send(path, body) {
  const response = await fetch(path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(answer.problem ?? "That didn't work. Try again."), { isOver: answer.isOver });
  return answer;
}

const steps = {
  async "sign-in"() {
    const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(await send("/sign-in/start", {}));
    const passkey = await navigator.credentials.get({ publicKey });
    await send("/sign-in", { answer: passkey.toJSON() });
    location.assign(button.dataset.next);
  },
  async add() {
    const link = location.hash.slice(1);
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(await send("/passkey/start", { link }));
    const passkey = await navigator.credentials.create({ publicKey });
    await send("/passkey", { link, answer: passkey.toJSON() });
    location.assign("/sign-in");
  },
};

button?.addEventListener("click", async () => {
  button.disabled = true;
  problem.textContent = "";
  try {
    await steps[button.dataset.passkey]();
  } catch (error) {
    // The browser's own words when somebody closes its window are about the specification.
    problem.textContent = error.name === "NotAllowedError" ? "The passkey wasn't used. Try again." : error.message;
    button.disabled = false;
    if (error.isOver) button.remove();
  }
});
`;
