import React from 'react';
import type { CashflowForecastPoint } from '../../types';
import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine
} from 'recharts';

interface DailySpendingPoint {
  day: number;
  dateLabel: string;
  shortLabel: string;
  amount: number;
  count: number;
  isToday: boolean;
}

interface ChartFormattingProps {
  isKo: boolean;
  formatMoney: (value: number) => string;
}

export const DailySpendingChart: React.FC<ChartFormattingProps & {
  dailySpendingChartData: DailySpendingPoint[];
  dailyAverage: number;
  isStealth: boolean;
}> = ({ dailySpendingChartData, dailyAverage, isKo, isStealth, formatMoney }) => (
  <ResponsiveContainer width="100%" height="100%" minHeight={200}>
    <AreaChart
      data={dailySpendingChartData}
      margin={{ top: 12, right: 12, left: -16, bottom: 0 }}
    >
      <defs>
        <linearGradient id="dailySpendingCurveGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.25} />
          <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
        </linearGradient>
      </defs>
      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
      <XAxis
        dataKey="day"
        stroke="#94a3b8"
        fontSize={10}
        tickLine={false}
        axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
        tickFormatter={(v) => (isKo ? `${v}일` : `${v}`)}
        interval={Math.max(1, Math.floor(dailySpendingChartData.length / 8))}
      />
      <YAxis
        stroke="#94a3b8"
        fontSize={9}
        tickLine={false}
        axisLine={false}
        tickFormatter={(v) => {
          if (v >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
          if (isKo && v >= 10000) return `${Math.round(v / 10000)}만`;
          if (!isKo && v >= 1000) return `${Math.round(v / 1000)}k`;
          return `${v}`;
        }}
      />
      <Tooltip
        content={({ active, payload }) => {
          if (active && payload && payload.length) {
            const data = payload[0].payload;
            return (
              <div className="p-2.5 rounded-xl border border-white/15 bg-[#090A0D]/95 text-xs shadow-xl backdrop-blur-2xl text-white">
                <div className="font-medium text-neutral-200 border-b border-white/[0.08] pb-1 mb-1">
                  {data.dateLabel} {data.isToday ? (isKo ? '(오늘)' : '(Today)') : ''}
                </div>
                <div className="flex items-center justify-between gap-3 text-sky-400 font-medium tabular-nums">
                  <span>{isKo ? '지출:' : 'Spending:'}</span>
                  <span className={isStealth ? 'blur-xs select-none' : ''}>
                    {formatMoney(data.amount)}
                  </span>
                </div>
                <div className="text-[11px] text-neutral-300 mt-0.5">
                  {isKo ? `결제 건수: ${data.count}건` : `Transactions: ${data.count}`}
                </div>
              </div>
            );
          }
          return null;
        }}
      />
      {dailyAverage > 0 && (
        <ReferenceLine 
          y={dailyAverage} 
          stroke="#94a3b8" 
          strokeDasharray="3 3" 
          strokeOpacity={0.6} 
        />
      )}
      <Area
        type="monotone"
        dataKey="amount"
        stroke="#38bdf8"
        strokeWidth={2}
        fill="url(#dailySpendingCurveGrad)"
      />
    </AreaChart>
  </ResponsiveContainer>
);

export const CashflowForecastChart: React.FC<ChartFormattingProps & {
  dataPoints: CashflowForecastPoint[];
}> = ({ dataPoints, isKo, formatMoney }) => (
  <ResponsiveContainer width="100%" height="100%" minHeight={200}>
    <ComposedChart 
      data={dataPoints} 
      margin={{ top: 10, right: 10, left: -15, bottom: 0 }}
    >
      <defs>
        <linearGradient id="forecastActualAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.2} />
          <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
        </linearGradient>
      </defs>
      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.03)" vertical={false} />
      <XAxis 
        dataKey="day" 
        tickLine={false} 
        stroke="#64748b" 
        fontSize={10} 
        tickFormatter={(v) => (isKo ? `${v}일` : `${v}`)} 
      />
      <YAxis 
        tickLine={false} 
        stroke="#64748b" 
        fontSize={9} 
        tickFormatter={(v) => {
          if (isKo) return `${Math.round(v / 10000)}만`;
          if (Math.abs(v) >= 1000000) return `${(v / 1000000).toFixed(1)}M`;
          if (Math.abs(v) >= 1000) return `${Math.round(v / 1000)}k`;
          return `${v}`;
        }} 
      />
      <Tooltip
        content={({ active, payload }) => {
          if (active && payload && payload.length) {
            const data = payload[0].payload;
            return (
              <div className="p-2.5 rounded-xl border border-white/[0.08] bg-[#08090D]/95 text-xs shadow-xl backdrop-blur-2xl text-white">
                <div className="font-medium border-b border-white/[0.06] pb-1 mb-1">
                  {isKo ? `${data.day}일` : `Day ${data.day}`}{' '}
                  {data.isPast
                    ? (isKo ? '(실제 실적)' : '(Actual)')
                    : data.isToday
                    ? (isKo ? '(오늘)' : '(Today)')
                    : (isKo ? '(예측)' : '(Projected)')}
                </div>
                {data.actualBalance !== undefined ? (
                  <div className="text-sky-400 font-normal tabular-nums">
                    {isKo ? '실제 누적:' : 'Actual:'} {formatMoney(data.actualBalance)}
                  </div>
                ) : (
                  <div className="text-blue-400 font-normal tabular-nums">
                    {isKo ? '예상 누적:' : 'Projected:'} {formatMoney(data.projectedBalance)}
                  </div>
                )}
                {data.upcomingSubscriptionSum > 0 && (
                  <div className="text-amber-400 text-[10px] mt-0.5 font-light tabular-nums">
                    {isKo ? '고정비 결제:' : 'Fixed bills:'} {formatMoney(data.upcomingSubscriptionSum)}
                  </div>
                )}
              </div>
            );
          }
          return null;
        }}
      />
      <ReferenceLine y={0} stroke="#a3a3a3" strokeDasharray="3 3" opacity={0.3} />
      <Area 
        type="monotone" 
        dataKey="actualBalance" 
        stroke="#38bdf8" 
        strokeWidth={2} 
        fill="url(#forecastActualAreaGrad)" 
        connectNulls={false} 
      />
      <Line 
        type="monotone" 
        dataKey="projectedBalance" 
        stroke="#38bdf8" 
        strokeWidth={2} 
        strokeDasharray="4 4" 
        dot={false} 
      />
    </ComposedChart>
  </ResponsiveContainer>
);
