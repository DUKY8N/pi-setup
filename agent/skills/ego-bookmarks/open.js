async function openBookmark(name) {
  const task = await createTaskSpace(`open ${name} ${Date.now()}`);
  const page = task.page("p1");
  await page.goto("chrome://bookmarks");
  const hits = await page.evaluate(async (q) => {
    const items = (await chrome.bookmarks.search(q)).filter((b) => b.url);
    const exact = items.filter((b) => b.title.toLowerCase() === q.toLowerCase());
    return (exact.length ? exact : items).map((b) => ({ title: b.title, url: b.url }));
  }, name);
  console.log(JSON.stringify(hits));
  if (hits.length === 1) {
    await page.goto(hits[0].url);
    await task.finish({ keep: ["p1"] });
  } else {
    await task.finish({ keep: [] });
  }
}
