import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';

export function ChartEmptyState({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="h-[260px] flex flex-col items-center justify-center text-center p-6 rounded-lg border border-dashed border-border bg-muted/20">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground mt-1 max-w-xs">{hint}</p>
    </div>
  );
}

export function DonutBreakdownChart({
  data,
  emptyTitle,
  emptyHint,
  onSelectSlice,
}: {
  data: Array<{ name: string; value: number; color: string; filterKey?: string }>;
  emptyTitle: string;
  emptyHint: string;
  onSelectSlice?: (item: { name: string; value: number; filterKey?: string }) => void;
}) {
  const nonZero = data.filter((d) => d.value > 0);
  if (nonZero.length === 0) {
    return <ChartEmptyState title={emptyTitle} hint={emptyHint} />;
  }

  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={nonZero}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={56}
            outerRadius={88}
            paddingAngle={2}
            onClick={(entry) => onSelectSlice?.(entry)}
            className={onSelectSlice ? 'cursor-pointer' : undefined}
          >
            {nonZero.map((entry, idx) => (
              <Cell key={idx} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MultiAreaTrendChart({
  data,
  series,
  emptyTitle,
  emptyHint,
}: {
  data: Array<Record<string, any>>;
  series: Array<{ key: string; label: string; color: string }>;
  emptyTitle: string;
  emptyHint: string;
}) {
  if (!data || data.length === 0) {
    return <ChartEmptyState title={emptyTitle} hint={emptyHint} />;
  }

  return (
    <div className="h-[260px] w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
          <Tooltip />
          <Legend />
          {series.map((s) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              fill={s.color}
              fillOpacity={0.16}
              strokeWidth={2}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MultiLineScoreChart({
  data,
  series,
  emptyTitle,
  emptyHint,
}: {
  data: Array<Record<string, any>>;
  series: Array<{ key: string; label: string; color: string }>;
  emptyTitle: string;
  emptyHint: string;
}) {
  if (!data || data.length === 0) {
    return <ChartEmptyState title={emptyTitle} hint={emptyHint} />;
  }

  return (
    <div className="h-[260px] w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} />
          <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
          <Tooltip />
          <Legend />
          {series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2.5}
              dot={{ r: 3 }}
              connectNulls
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function HorizontalRankingBarChart({
  data,
  valueLabel,
  emptyTitle,
  emptyHint,
  onSelectBar,
}: {
  data: Array<{ id: string; name: string; value: number }>;
  valueLabel: string;
  emptyTitle: string;
  emptyHint: string;
  onSelectBar?: (id: string) => void;
}) {
  if (!data || data.length === 0) {
    return <ChartEmptyState title={emptyTitle} hint={emptyHint} />;
  }

  return (
    <div className="h-[280px] w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 16, right: 16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
          <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
          <Tooltip />
          <Bar
            dataKey="value"
            name={valueLabel}
            fill="#059669"
            radius={[0, 4, 4, 0]}
            onClick={(entry) => entry?.id && onSelectBar?.(entry.id)}
            className={onSelectBar ? 'cursor-pointer' : undefined}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function VerticalBarComparisonChart({
  data,
  bars,
  xKey = 'name',
  stacked = false,
  emptyTitle,
  emptyHint,
  onSelectBar,
}: {
  data: Array<Record<string, any>>;
  bars: Array<{ key: string; label: string; color: string }>;
  xKey?: string;
  stacked?: boolean;
  emptyTitle: string;
  emptyHint: string;
  onSelectBar?: (item: Record<string, any>) => void;
}) {
  if (!data || data.length === 0) {
    return <ChartEmptyState title={emptyTitle} hint={emptyHint} />;
  }

  return (
    <div className="h-[260px] w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey={xKey} tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
          <Tooltip />
          <Legend />
          {bars.map((b) => (
            <Bar
              key={b.key}
              dataKey={b.key}
              name={b.label}
              stackId={stacked ? 'stack' : undefined}
              fill={b.color}
              radius={stacked ? undefined : [4, 4, 0, 0]}
              onClick={(entry) => onSelectBar?.(entry)}
              className={onSelectBar ? 'cursor-pointer' : undefined}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
