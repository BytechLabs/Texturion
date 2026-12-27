/* Loonext Text us widget. Install with one script tag carrying data-key. */
(function mountWidget() {
  "use strict";

  const script = document.currentScript;
  if (!script) return;

  const {key} = script.dataset;
  if (!key) {
    // Said out loud, or it would fail silently on every page of their site.
    console.error("[loonext] widget.js needs a data-key attribute");
    return;
  }

  // Accents are escaped: a page that isn't UTF-8 would read them wrong.
  const COPY = {
    en: {
      launch: "Text us",
      close: "Close",
      name: "Your name",
      phone: "Mobile number",
      message: "How can we help?",
      honeypot: "Leave this empty",
      code: "6-digit code",
      codeTitle: "Check your phone",
      codeSub: "Enter the code we texted to {phone}.",
      startOver: "Get a new code or change the number",
      needPhone: "Enter a mobile number we can text back.",
      needMessage: "Tell us how we can help.",
      badCode: "That code did not work. Check it, or get a new one.",
      tooMany: "Too many tries. Wait a minute and try again.",
      startSub: "We will text you back.",
      challenge: "Spam protection",
      sendCode: "Text me a code",
      sendMessage: "Send my message",
      justSent: "We just texted {phone}. It can take a minute.",
      sentTitle: "Sent",
      sentSub: "We will text you back on {phone}.",
      failed: "That did not work. Try again in a moment.",
      poweredBy: "Powered by Loonext"
    },
    "fr-CA": {
      launch: "\u00C9crivez-nous",
      close: "Fermer",
      name: "Votre nom",
      phone: "Num\u00E9ro de mobile",
      message: "Comment pouvons-nous vous aider ?",
      honeypot: "Laissez ce champ vide",
      code: "Code \u00E0 6 chiffres",
      codeTitle: "V\u00E9rifiez votre t\u00E9l\u00E9phone",
      codeSub: "Entrez le code envoy\u00E9 au {phone}.",
      startOver: "Nouveau code ou autre num\u00E9ro",
      needPhone: "Entrez un num\u00E9ro de mobile o\u00F9 vous r\u00E9pondre.",
      needMessage: "Dites-nous comment vous aider.",
      badCode: "Ce code n'a pas fonctionn\u00E9. V\u00E9rifiez-le ou demandez-en un autre.",
      tooMany: "Trop d'essais. Attendez une minute et r\u00E9essayez.",
      startSub: "Nous vous r\u00E9pondrons par texto.",
      challenge: "Protection antipourriel",
      sendCode: "Envoyez-moi un code",
      sendMessage: "Envoyer mon message",
      justSent: "Nous venons d'\u00E9crire au {phone}. Il faut parfois une minute.",
      sentTitle: "Envoy\u00E9",
      sentSub: "Nous vous r\u00E9pondrons par texto au {phone}.",
      failed: "\u00C7a n'a pas fonctionn\u00E9. R\u00E9essayez dans un moment.",
      poweredBy: "Propuls\u00E9 par Loonext"
    }
  };
  const {lang} = script.dataset;
  const t = COPY[lang] || COPY.en;

  const {origin} = new URL(script.src, location.href);
  const accent = script.dataset.accent || "#1f2421";
  const label = script.dataset.label || t.launch;
  const side = script.dataset.side === "left" ? "left" : "right";

  const host = document.createElement("div");
  host.dataset.loonextWidget = "";
  const root = host.attachShadow({ mode: "open" });
  document.body.append(host);

  const style = document.createElement("style");
  style.textContent = [
    ":host{all:initial}",
    "[hidden]{display:none!important}",
    "*{box-sizing:border-box;font-family:system-ui,-apple-system,Segoe UI,sans-serif}",
    `.wrap{position:fixed;bottom:20px;${side}:20px;z-index:2147483000}`,
    // 44px is the floor for a touch target, and the launcher is the one control
    // somebody hits with a thumb while holding a phone in the other hand.
    ".launch{display:flex;align-items:center;gap:8px;min-height:48px;padding:0 20px;",
    `border:0;border-radius:999px;background:${accent};color:#fff;`,
    "font-size:15px;font-weight:600;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.18)}",
    ".launch:focus-visible,.panel :focus-visible{outline:3px solid #7c9a3f;outline-offset:2px}",
    ".panel{width:min(340px,calc(100vw - 40px));background:#fff;color:#1f2421;",
    "max-height:calc(100vh - 40px);overflow:auto;border-radius:16px;padding:18px;box-shadow:0 18px 50px rgba(0,0,0,.22)}",
    "h2{margin:0 0 4px;font-size:16px}",
    "p{margin:0 0 14px;font-size:13px;color:#5b6157}",
    "label{display:block;font-size:12px;font-weight:600;margin:10px 0 4px}",
    // 16px on the inputs, deliberately: anything smaller makes iOS Safari zoom
    // the whole page on focus, which throws the visitor out of the form.
    "input,textarea{width:100%;min-height:44px;padding:10px;border:1px solid #cfd3ca;",
    "border-radius:10px;font-size:16px;background:#fff;color:#1f2421}",
    "textarea{min-height:76px;resize:vertical}",
    ".send{width:100%;min-height:48px;margin-top:14px;border:0;border-radius:12px;",
    `background:${accent};color:#fff;font-size:15px;font-weight:600;cursor:pointer}`,
    ".send[disabled]{opacity:.55;cursor:default}",
    ".close{position:absolute;top:10px;right:10px;min-width:44px;min-height:44px;",
    "border:0;background:transparent;font-size:20px;line-height:1;cursor:pointer;color:#5b6157}",
    ".panelwrap{position:relative}",
    ".again{display:block;width:100%;min-height:44px;margin-top:4px;border:0;background:transparent;",
    "color:#1f2421;font-size:14px;text-decoration:underline;cursor:pointer}",
    ".err{margin:10px 0 0;font-size:13px;color:#a4342b}",
    ".err:empty{margin:0}",
    // 11px at #6b7168 on the panel's white is 4.9:1, past AA for small text.
    ".by{margin:12px 0 0;text-align:center;font-size:11px}",
    ".by a{color:#6b7168;text-decoration:none}",
    ".by a:hover,.by a:focus-visible{text-decoration:underline}",
    // The honeypot. Off-screen rather than display:none, because some bots
    // skip hidden fields and the point is that they fill it in.
    ".hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}",
    "@media (prefers-reduced-motion: no-preference){",
    ".panel{animation:pop .16s ease-out}",
    "@keyframes pop{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}}",
  ].join("");
  root.append(style);

  const wrap = document.createElement("div");
  wrap.className = "wrap";
  wrap.innerHTML =
    `<button class="launch" type="button" aria-haspopup="dialog" aria-expanded="false">` +
    `<span></span></button>` +
    // Named by its heading: without that a screen reader only says "dialog".
    `<div class="panelwrap"><div class="panel" role="dialog" aria-modal="true" ` +
    `aria-labelledby="lx-title" hidden>` +
    `<button class="close" type="button" aria-label="${t.close}">&times;</button>` +
    `<h2 id="lx-title"></h2><p class="sub" role="status"></p>` +
    `<form novalidate>` +
    `<div class="step-one">` +
    `<label for="lx-name">${t.name}</label>` +
    `<input id="lx-name" name="name" maxlength="120" autocomplete="name" required>` +
    `<label for="lx-phone">${t.phone}</label>` +
    `<input id="lx-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" required>` +
    `<label for="lx-msg">${t.message}</label>` +
    `<textarea id="lx-msg" name="message" maxlength="1000" required></textarea>` +
    `<div class="hp"><label for="lx-web">${t.honeypot}</label>` +
    `<input id="lx-web" name="website" tabindex="-1" autocomplete="off"></div>` +
    `</div>` +
    `<div class="step-two" hidden>` +
    `<label for="lx-code">${t.code}</label>` +
    `<input id="lx-code" name="code" inputmode="numeric" autocomplete="one-time-code" ` +
    `maxlength="6" pattern="\\d{6}">` +
    `</div>` +
    // Above the button: with the keyboard up, what is below it is out of sight.
    `<p class="err" role="alert"></p>` +
    `<button class="send" type="submit"></button>` +
    `<button class="again" type="button" hidden>${t.startOver}</button>` +
    `</form>` +
    // In the panel, never on the bubble that sits on their homepage all day
    // (#232). A plain link: no beacon, no id. Without `noreferrer`, which would
    // hide that the widget sent them.
    `<p class="by"><a href="https://loonext.com/?ref=widget" target="_blank" ` +
    `rel="noopener">${t.poweredBy}</a></p>` +
    `</div></div>`;
  root.append(wrap);

  const launcher = root.querySelector(".launch");
  const panel = root.querySelector(".panel");
  const form = root.querySelector("form");
  const stepOne = root.querySelector(".step-one");
  const stepTwo = root.querySelector(".step-two");
  const send = root.querySelector(".send");
  const again = root.querySelector(".again");
  const closer = root.querySelector(".close");
  const phone = root.querySelector("#lx-phone");
  const message = root.querySelector("#lx-msg");
  const code = root.querySelector("#lx-code");
  const err = root.querySelector(".err");
  const title = root.querySelector("h2");
  const sub = root.querySelector(".sub");

  launcher.querySelector("span").textContent = label;
  let step = "ask";
  /** The code on its way: which one, to which number, and since when. */
  let texted = null;

  function show(next, instead) {
    step = next;
    const coding = step === "code";
    const [heading, words] = {
      ask: [label, t.startSub],
      code: [t.codeTitle, t.codeSub],
      done: [t.sentTitle, t.sentSub],
    }[step];
    form.hidden = step === "done";
    stepOne.hidden = coding;
    stepTwo.hidden = !coding;
    again.hidden = !coding;
    title.textContent = heading;
    sub.textContent = (instead ?? words).replace("{phone}", () => texted.phone.replaceAll(" ", "\u00A0"));
    send.textContent = coding ? t.sendMessage : t.sendCode;
    if (!panel.hidden) focusFirst();
  }

  function inReach(selector) {
    return [...panel.querySelectorAll(selector)].filter((el) => !el.closest("[hidden]"));
  }

  // The first thing a keyboard or screen-reader user needs is to BE in the
  // dialog they just opened.
  function focusFirst() {
    (inReach("input:not([tabindex='-1'])")[0] ?? closer).focus();
  }

  function open() {
    panel.hidden = false;
    launcher.hidden = true;
    launcher.setAttribute("aria-expanded", "true");
    focusFirst();
  }

  function close() {
    panel.hidden = true;
    // The next time it opens is for another message.
    if (step === "done") {
      message.value = "";
      code.value = "";
      texted = null;
      show("ask");
    }
    launcher.hidden = false;
    launcher.setAttribute("aria-expanded", "false");
    // Back where they were, or a keyboard user lands at the top of the page.
    launcher.focus();
  }

  launcher.addEventListener("click", open);
  closer.addEventListener("click", close);

  panel.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      close();
      return;
    }
    if (event.key !== "Tab") return;
    // The trap. Without it, Tab walks out of the dialog and into the host
    // page's own links behind it, which for a screen-reader user is silent.
    const focusable = inReach("button, input:not([tabindex='-1']), textarea, iframe, a");
    const { 0: first } = focusable;
    const last = focusable[focusable.length - 1];
    const active = root.activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  });

  function unpackResponse(response) {
    return response
      .json()
      .catch(() => ({}))
      .then((payload) => ({ ok: response.ok, payload }));
  }

  function digits(value) {
    return value.replaceAll(/\D/g, "");
  }

  function formText(data, field) {
    const value = data.get(field);
    return typeof value === "string" ? value : "";
  }

  function post(path, body) {
    return fetch(origin.replace("//app.", "//api.") + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).then(unpackResponse);
  }

  function turnstileToken() {
    return new Promise((resolve) => {
      const frame = document.createElement("iframe");
      frame.title = t.challenge;
      frame.style.cssText = "width:100%;height:66px;border:0";
      const url = new URL("/widget-challenge", origin);
      url.searchParams.set("parent", location.origin);
      url.searchParams.set("lang", lang === "fr-CA" ? lang : "en");

      function finish(token) {
        clearTimeout(timer);
        window.removeEventListener("message", receive);
        frame.remove();
        resolve(token ?? undefined);
      }

      function receive(event) {
        if (event.origin === origin && event.source === frame.contentWindow &&
            event.data?.type === "loonext-widget-captcha") {
          finish(typeof event.data.token === "string" ? event.data.token : undefined);
        }
      }

      const timer = setTimeout(finish, 20_000);
      window.addEventListener("message", receive);
      frame.src = url.href;
      form.before(frame);
    });
  }

  // What they typed stays, so a wrong digit is all there is to put right.
  again.addEventListener("click", () => {
    err.textContent = "";
    code.value = "";
    show("ask");
    phone.focus();
  });

  function whyNot(error) {
    if (error?.code === "rate_limited") return t.tooMany;
    if (error?.code !== "forbidden" && error?.code !== "validation_failed") return t.failed;
    if (step === "code") return t.badCode;
    if (error.message.startsWith("Captcha")) return t.failed;
    return error.code === "validation_failed" ? t.needPhone : error.message;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    err.textContent = "";
    // Before a code is texted: afterwards an empty message would look like a wrong code.
    if (step === "ask") {
      const missing = [[phone, t.needPhone], [message, t.needMessage]].find(([field]) => field.value.trim() === "");
      if (missing) {
        const [field, words] = missing;
        err.textContent = words;
        field.focus();
        return;
      }
      // One number gets one code a minute, and the one on its way still works.
      if (texted && digits(texted.phone) === digits(phone.value) && Date.now() - texted.at < 60_000) {
        show("code", t.justSent);
        return;
      }
    }
    send.disabled = true;
    const data = new FormData(form);

    const request =
      step === "ask"
        ? turnstileToken().then((token) => post("/widget/start", {
            widgetKey: key,
            phone: formText(data, "phone"),
            website: formText(data, "website"),
            turnstileToken: token,
            lang,
          }))
        : post("/widget/verify", {
            verificationId: texted.id,
            code: formText(data, "code"),
            name: formText(data, "name"),
            message: formText(data, "message"),
          });

    request
      .then((result) => {
        send.disabled = false;
        if (!result.ok) {
          err.textContent = whyNot(result.payload?.error);
          return;
        }
        if (step === "ask") {
          texted = { id: result.payload.verificationId, phone: formText(data, "phone").trim(), at: Date.now() };
          show("code");
          return;
        }
        show("done");
      })
      .catch(() => {
        send.disabled = false;
        err.textContent = t.failed;
      });
  });

  show("ask");
})();
