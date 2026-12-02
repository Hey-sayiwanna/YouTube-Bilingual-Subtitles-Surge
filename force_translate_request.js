const url = new URL($request.url);

if (
  (url.hostname === "www.youtube.com" ||
    url.hostname === "m.youtube.com") &&
  url.pathname === "/api/timedtext"
) {
  /*
   * 只添加本项目使用的 Translate 标记。
   *
   * 不删除、不修改 YouTube 原有参数：
   * lang=ko / lang=en
   * kind=asr
   * name=字幕轨道ID
   * signature
   * 以及其他参数
   */
  if (!url.searchParams.has("subtype")) {
    url.searchParams.set("subtype", "Translate");
  }

  /*
   * v43 唯一例外：非中文原轨上的 tlang=zh*。
   * YouTube 的「自动翻译 → 中文」以及去广告模块的「字幕翻译语言=zh-Hans」
   * 会请求 lang=en&tlang=zh-Hans，服务器返回的就已经是机翻中文，但 lang 仍是 en，
   * 本模块会用英文模型去断句再翻译一遍（中中重复 / 断句错乱）。
   * 去掉这个 tlang，取回原文，由本模块生成双语。
   * 原轨本身是中文（lang=zh*，含繁→简）或语言未知时保持不动，v42 中文原样清理不受影响。
   */
  const tlang = (url.searchParams.get("tlang") ?? "").trim().toLowerCase();
  const sourceLanguage = (url.searchParams.get("lang") ?? "").trim().toLowerCase().replaceAll("_", "-").split("-")[0];
  const chineseSource = ["zh", "cmn", "yue", "wuu", "nan", "hak", "gan", "hsn", "cdo"].includes(sourceLanguage);
  const unknownSource = ["", "und", "auto", "mul", "zxx"].includes(sourceLanguage);
  // v46：双语字幕脚本自己去取 YouTube 官方中文机翻（subtype=HeySayiwannaNativeZH）时不动它。
  const nativeFetch = url.searchParams.get("subtype") === "HeySayiwannaNativeZH";
  if (/^zh(?:[-_]|$)/.test(tlang) && !chineseSource && !unknownSource && !nativeFetch) {
    url.searchParams.delete("tlang");
  }
}

$done({
  url: url.toString(),
  headers: $request.headers
});
