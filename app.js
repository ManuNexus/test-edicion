(() => {
  const $ = (s) => document.querySelector(s);
  const show = (id) => {
    document.querySelectorAll(".screen").forEach((el) => (el.hidden = el.id !== id));
    window.scrollTo(0, 0);
  };

  const token = (location.hash.slice(1) || new URLSearchParams(location.search).get("t") || "").trim();
  const doneKey = `blindtest:done:${token}`;
  let test;
  const ranks = {}; // letter -> 1..3
  const watched = new Set();
  const startedAt = new Date().toISOString();

  async function init() {
    if (!/^[a-z0-9]{8,64}$/i.test(token)) return show("error");
    let config;
    try {
      [config, test] = await Promise.all([
        fetch("config.json", { cache: "no-store" }).then((r) => r.json()),
        fetch(`t/${token}.json`, { cache: "no-store" }).then((r) => {
          if (!r.ok) throw new Error("not found");
          return r.json();
        }),
      ]);
    } catch {
      return show("error");
    }
    test.endpoint = config.endpoint;
    test.ntfyTopic = config.ntfyTopic;
    document.querySelectorAll("[data-name]").forEach((el) => (el.textContent = test.name ? el.dataset.prefix + test.name : ""));
    test.label = test.name || test.label;

    const prev = localStorage.getItem(doneKey);
    if (prev) {
      $("#done-ranking").textContent = prev;
      return show("done");
    }

    if (test.original) {
      $("#original").src = test.original;
      $("#original-wrap").hidden = false;
    }
    renderCards();
    show("intro");
  }

  function renderCards() {
    const tpl = $("#card-tpl");
    for (const v of test.videos) {
      const node = tpl.content.firstElementChild.cloneNode(true);
      node.dataset.letter = v.letter;
      node.querySelector(".letter").textContent = `Video ${v.letter}`;
      const video = node.querySelector("video");
      video.src = v.src;
      video.addEventListener("play", () => {
        // pause the others so they don't play over each other
        document.querySelectorAll("video").forEach((o) => o !== video && o.pause());
        watched.add(v.letter);
      });
      node.querySelectorAll(".rank button").forEach((btn) =>
        btn.addEventListener("click", () => setRank(v.letter, Number(btn.dataset.pos))),
      );
      $("#cards").appendChild(node);
    }
  }

  function setRank(letter, pos) {
    // A position can only belong to one video: swap if taken.
    const holder = Object.keys(ranks).find((l) => ranks[l] === pos && l !== letter);
    if (holder) {
      if (ranks[letter]) ranks[holder] = ranks[letter];
      else delete ranks[holder];
    }
    ranks[letter] = pos;
    // If two are ranked, the third is implied.
    const letters = test.videos.map((v) => v.letter);
    const unranked = letters.filter((l) => !ranks[l]);
    if (unranked.length === 1) {
      const used = Object.values(ranks);
      ranks[unranked[0]] = [1, 2, 3].find((p) => !used.includes(p));
    }
    paint();
  }

  function ordered() {
    return Object.keys(ranks).sort((a, b) => ranks[a] - ranks[b]);
  }

  function paint() {
    document.querySelectorAll(".card").forEach((card) => {
      const r = ranks[card.dataset.letter];
      if (r) card.dataset.rank = r;
      else delete card.dataset.rank;
      const badge = card.querySelector(".badge");
      badge.hidden = !r;
      badge.textContent = r ? ["", "1st", "2nd", "3rd"][r] : "";
      card.querySelectorAll(".rank button").forEach((b) =>
        b.setAttribute("aria-pressed", String(Number(b.dataset.pos) === r)),
      );
    });
    const complete = Object.keys(ranks).length === 3;
    $("#ranking-summary").textContent = complete ? `Your ranking: ${ordered().join(" > ")}` : "";
    $("#submit").disabled = !complete;
  }

  async function submit() {
    const btn = $("#submit");
    btn.disabled = true;
    btn.textContent = "Sending…";
    $("#submit-error").hidden = true;
    const ranking = ordered();
    // Sent by email via FormSubmit; field names are what you see in the email.
    const payload = {
      _subject: `Test a ciegas · ${test.label}: ${ranking.join(" > ")}`,
      _template: "table",
      _captcha: "false",
      Influencer: test.label,
      "1º": ranking[0],
      "2º": ranking[1],
      "3º": ranking[2],
      Comentario: $("#comment").value.trim() || "(sin comentario)",
      "Vídeos reproducidos": [...watched].sort().join(", ") || "ninguno",
      Inicio: startedAt,
      Envio: new Date().toISOString(),
      Token: token,
      Navegador: navigator.userAgent,
    };
    // Two independent channels; the answer counts as sent if either accepts it.
    const toEmail = fetch(test.endpoint, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "Content-Type": "application/json", Accept: "application/json" },
    })
      .then((r) => r.json())
      .then((j) => String(j.success) === "true");
    const toNtfy = test.ntfyTopic
      ? fetch("https://ntfy.sh/", {
          method: "POST",
          body: JSON.stringify({
            topic: test.ntfyTopic,
            title: `${test.label}: ${ranking.join(" > ")}`,
            tags: ["trophy"],
            message: Object.entries(payload)
              .filter(([k]) => !k.startsWith("_"))
              .map(([k, v]) => `${k}: ${v}`)
              .join("\n"),
          }),
        }).then((r) => r.ok)
      : Promise.resolve(false);
    const results = await Promise.allSettled([toEmail, toNtfy]);
    const ok = results.some((r) => r.status === "fulfilled" && r.value === true);
    if (!ok) {
      btn.disabled = false;
      btn.textContent = "Submit my ranking";
      $("#submit-error").hidden = false;
      return;
    }
    const txt = ranking.join(" > ");
    localStorage.setItem(doneKey, txt);
    $("#done-ranking").textContent = txt;
    show("done");
  }

  $("#start").addEventListener("click", () => show("test"));
  $("#submit").addEventListener("click", submit);
  init();
})();
