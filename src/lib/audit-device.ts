// Descriptive only: user agents can be modified by clients.
export function describeAuditDevice(raw: string | null | undefined) {
  const ua = raw || "";
  const match = (pattern: RegExp) => pattern.exec(ua)?.[1];
  const browsers: [string, RegExp][] = [
    ["Microsoft Edge", /(?:EdgA|EdgiOS|Edg|Edge)\/([\d.]+)/],
    ["Opera", /(?:OPR|Opera)\/([\d.]+)/],
    ["Samsung Internet", /SamsungBrowser\/([\d.]+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/],
    ["Google Chrome", /(?:Chrome|CriOS)\/([\d.]+)/],
    ["Safari", /Version\/([\d.]+).*Safari\//],
  ];
  const browser = browsers.find(([, pattern]) => pattern.test(ua));
  const name = browser
    ? browser[0] + " " + (match(browser[1])?.split(".")[0] || "")
    : ua
      ? "Navegador / aplicativo não identificado"
      : "Não informado";
  const android = match(/Android ([\d.]+)/),
    ios = match(/(?:CPU(?: iPhone)? OS|iPhone OS) ([\d_]+)/);
  const os = /Android/i.test(ua)
    ? "Android" + (android ? " " + android : "")
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS" + (ios ? " " + ios.replaceAll("_", ".") : "")
      : /Windows/.test(ua)
        ? "Windows"
        : /Macintosh|Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "Sistema não identificado";
  const type =
    /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))
      ? "Tablet"
      : /Mobile|iPhone|Android|iPod/.test(ua)
        ? "Celular"
        : /Windows|Macintosh|Linux/.test(ua)
          ? "Computador"
          : "Dispositivo não identificado";
  return { name, os: os + (/Win64|x64|x86_64|aarch64/.test(ua) ? " · 64 bits" : ""), type };
}
