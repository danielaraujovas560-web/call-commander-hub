import { CheckCheck, Phone } from "lucide-react";

interface WhatsAppMessagePreviewProps {
  nomeEmpresa?: string;
  mensagem?: string;
  imagemUrl?: string;
}

const EXEMPLOS_VARIAVEIS: Record<string, string> = {
  "{{origem}}": "(27) 99999-8888",
  "{{numero}}": "(27) 99999-8888",
  "{{destino}}": "0800 123 4567",
  "{{fila}}": "Suporte Técnico",
  "{{ramal}}": "1001 - João",
  "{{data}}": "01/12/2026",
  "{{hora}}": "16:45",
  "{{status}}": "Não atendida",
};

function renderPreviewText(texto: string) {
  let resultado = texto;
  for (const [chave, valor] of Object.entries(EXEMPLOS_VARIAVEIS)) {
    resultado = resultado.replaceAll(chave, valor);
  }
  return resultado;
}

export function WhatsAppMessagePreview({
  nomeEmpresa = "Sua Empresa",
  mensagem = "",
  imagemUrl,
}: WhatsAppMessagePreviewProps) {
  const textoFormatado = mensagem.trim()
    ? renderPreviewText(mensagem)
    : "Digite a mensagem ao lado para visualizar como o cliente vai receber no WhatsApp...";

  return (
    <div className="rounded-xl border overflow-hidden shadow-sm bg-[#efeae2] dark:bg-zinc-900 select-none">
      {/* Cabeçalho estilo WhatsApp */}
      <div className="bg-[#075e54] text-white px-3 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-8 w-8 rounded-full bg-white/20 flex items-center justify-center text-xs font-bold shrink-0">
            {nomeEmpresa.slice(0, 2).toUpperCase()}
          </div>
          <div className="truncate">
            <p className="text-xs font-semibold truncate">{nomeEmpresa}</p>
            <p className="text-[10px] text-emerald-100/80">online</p>
          </div>
        </div>
        <Phone className="h-3.5 w-3.5 opacity-80 shrink-0" />
      </div>

      {/* Área do chat com fundo padrão */}
      <div
        className="p-3 min-h-[240px] flex flex-col justify-end"
        style={{
          backgroundImage:
            "radial-gradient(rgba(0,0,0,0.06) 1px, transparent 0)",
          backgroundSize: "14px 14px",
        }}
      >
        {/* Balão da mensagem */}
        <div className="relative max-w-[92%] rounded-lg rounded-tl-none bg-white dark:bg-zinc-800 px-3 py-2 shadow-sm text-zinc-800 dark:text-zinc-100">
          {imagemUrl && (
            <img
              src={imagemUrl}
              alt="Anexo"
              className="mb-1.5 rounded-md max-h-36 w-full object-cover"
            />
          )}

          <p
            className={`text-xs whitespace-pre-wrap break-words leading-relaxed ${
              !mensagem.trim() ? "italic text-muted-foreground" : ""
            }`}
          >
            {textoFormatado}
          </p>

          <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-zinc-400">
            <span>16:45</span>
            <CheckCheck className="h-3.5 w-3.5 text-sky-500" />
          </div>
        </div>
      </div>
    </div>
  );
}
