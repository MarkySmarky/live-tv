// The invented list that the speed checks (performance.spec.mjs) and tools/speed/trace.mjs use.
// As big as the real list, but invented: 180 countries, 29 categories, 10,000 channels.
export function bigCatalog() {
  const countries = [{ code: 'IL', name: 'Israel', flag: '', count: 0 }];
  for (let i = 1; i < 180; i++) countries.push({ code: 'X' + i, name: 'Country ' + i, flag: '', count: 0 });
  const categories = Array.from({ length: 29 }, (_, i) => ({ id: 'c' + i, name: 'Category ' + i, count: 0 }));
  const channels = Array.from({ length: 10000 }, (_, i) => {
    const country = countries[i % 6 ? i % 180 : 0], category = categories[i % 29];   // Israel gets the long list
    country.count++; category.count++;
    return { id: 'perf' + i, n: 'Channel ' + i, c: country.code, k: [category.id], l: '', s: [{ u: `https://s.tv/p${i}-ok.m3u8`, q: '' }] };
  });
  return { updated: new Date().toISOString(), countries, categories, channels };
}
