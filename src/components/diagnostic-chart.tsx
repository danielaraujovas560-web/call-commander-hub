import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export type DiagnosticSeries = { key: string; name: string; color?: string };
const palette = ["#3b82f6", "#14b8a6", "#a855f7", "#f59e0b"];
const numeric = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const number = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const diagnosticTime = (at: number, seconds: boolean) =>
  new Date(at).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
  });
export function DiagnosticChart({
  rows,
  series,
  unit = "",
  height = 192,
  showLegend = true,
}: {
  rows: readonly object[];
  series: readonly DiagnosticSeries[];
  unit?: string;
  height?: number;
  showLegend?: boolean;
}) {
  const [width, setWidth] = useState(600);
  const data = rows
    .map((row) => row as Record<string, unknown>)
    .filter((row) => numeric(row.at))
    .sort((a, b) => Number(a.at) - Number(b.at));
  const valid = data.filter((row) => series.some((s) => numeric(row[s.key])));
  if (!valid.length)
    return (
      <div
        className="flex items-center justify-center rounded-lg border border-dashed bg-muted/20 text-sm text-muted-foreground"
        style={{ height }}
      >
        Aguardando amostras válidas.
      </div>
    );
  const start = Number(data[0].at),
    end = Number(data.at(-1)!.at),
    span = end - start;
  const seconds = span < 300000,
    limit = width < 360 ? 2 : width < 600 ? 4 : 6;
  const available = [...new Set(data.map((row) => Number(row.at)))];
  const count = Math.min(limit, available.length);
  const candidates = Array.from(
    { length: count },
    (_, i) => available[Math.round((i * (available.length - 1)) / Math.max(1, count - 1))],
  );
  const seen = new Set<string>(),
    ticks = candidates.filter((at) => {
      const label = diagnosticTime(at, seconds);
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  const domain: [number, number] = span > 0 ? [start, end] : [start - 1000, end + 1000];
  return (
    <div
      className="min-w-0 space-y-2"
      role="group"
      aria-label={series.map((s) => s.name).join(", ") + " — histórico"}
    >
      {showLegend && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((s, i) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color || palette[i % palette.length] }}
              />
              {s.name}
            </span>
          ))}
          {unit && <span className="ml-auto">{unit}</span>}
        </div>
      )}
      <div className="w-full min-w-0 text-muted-foreground" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%" onResize={(w) => setWidth(w)}>
          <LineChart data={data} margin={{ top: 10, right: 18, bottom: 4, left: 0 }}>
            <CartesianGrid
              vertical={false}
              stroke="currentColor"
              strokeOpacity={0.12}
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="at"
              type="number"
              domain={domain}
              ticks={ticks}
              tickFormatter={(v) => diagnosticTime(Number(v), seconds)}
              tick={{ fontSize: 11, fill: "currentColor" }}
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              height={28}
              minTickGap={16}
              interval="preserveStartEnd"
            />
            <YAxis
              domain={[0, (max: number) => Math.max(1, max * 1.08)]}
              tickCount={4}
              tickFormatter={(v) => number(Number(v))}
              tick={{ fontSize: 11, fill: "currentColor" }}
              tickLine={false}
              axisLine={false}
              width={52}
            />
            <Tooltip
              labelFormatter={(v) => new Date(Number(v)).toLocaleString("pt-BR")}
              formatter={(v) => (numeric(v) ? number(v) + (unit ? " " + unit : "") : "—")}
              contentStyle={{
                backgroundColor: "var(--color-popover)",
                color: "var(--color-popover-foreground)",
                borderRadius: 8,
                fontSize: 12,
              }}
              cursor={{ stroke: "currentColor", strokeOpacity: 0.2 }}
            />
            {series.map((s, i) => (
              <Line
                key={s.key}
                name={s.name}
                dataKey={s.key}
                type="linear"
                stroke={s.color || palette[i % palette.length]}
                strokeWidth={2}
                dot={valid.length < 3 ? { r: 3 } : false}
                activeDot={{ r: 4 }}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
