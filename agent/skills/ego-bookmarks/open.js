async function openBookmark(name) {
  const task = await createTaskSpace(`open ${name} ${Date.now()}`);
  const page = task.page("p1");
  await page.goto("https://app.raindrop.io/my/0");
  const items = [];
  for (let p = 0; ; p++) {
    const res = await page.fetch(
      `https://api.raindrop.io/v1/raindrops/0?perpage=50&page=${p}&search=${encodeURIComponent(name)}`,
      { credentials: "include", timeout: 10_000 },
    );
    const body = res.status === 401 ? null : JSON.parse(res.body);
    if (!body?.result) {
      console.log(JSON.stringify({ error: "login" }));
      await task.finish({ keep: ["p1"] });
      return;
    }
    items.push(...body.items.map((b) => ({ title: b.title, url: b.link })));
    if (!body.items.length || items.length >= body.count) break;
  }
  const exact = items.filter((b) => b.title.toLowerCase() === name.toLowerCase());
  const hits = exact.length ? exact : items;
  console.log(JSON.stringify(hits));
  if (hits.length === 1) {
    await page.goto(hits[0].url);
    await task.finish({ keep: ["p1"] });
  } else {
    await task.finish({ keep: [] });
  }
}
