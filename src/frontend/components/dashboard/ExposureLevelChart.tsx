"use client";

import { useState } from "react";
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  Legend,
  Sector,
} from "recharts";
import { ShieldCheck } from "lucide-react";

interface ScanEntry {
  results: any;
  created_at: string;
}

interface Props {
  scans: ScanEntry[];
}

const PLATFORM_COLORS: Record<string, string> = {
  GitHub: "#FF6B00",
  Reddit: "#FF0033",
  Twitter: "#FF3300",
  Instagram: "#FF4D6D",
  Medium: "#FF8C00",
  Pinterest: "#FF2D55",
  Behance: "#FF6347",
};

// Count how many times each platform was FOUND across all scans
function buildPieData(scans: ScanEntry[]) {
  const counts: Record<string, number> = {};
  scans.forEach((scan) => {
    (scan.results as any[]).forEach((r: any) => {
      if (r.status === "FOUND") {
        counts[r.platform] = (counts[r.platform] || 0) + 1;
      }
    });
  });
  return Object.entries(counts)
    .map(([name, value]) => ({
      name,
      value,
      color: PLATFORM_COLORS[name] ?? "#FF6B00",
    }))
    .sort((a, b) => b.value - a.value);
}

const renderActiveShape = (props: any) => {
  const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill, payload, value } = props;
  return (
    <g>
      <text x={cx} y={cy} dy={-8} textAnchor="middle" fill="#ffffff" className="text-xl font-bold">
        {value}
      </text>
      <text x={cx} y={cy} dy={16} textAnchor="middle" fill="#888" className="text-xs">
        {payload.name}
      </text>
      <Sector
        cx={cx}
        cy={cy}
        innerRadius={innerRadius}
        outerRadius={outerRadius + 8}
        startAngle={startAngle}
        endAngle={endAngle}
        fill={fill}
        style={{ filter: `drop-shadow(0px 0px 10px ${fill})` }}
      />
    </g>
  );
};

export default function ExposureLevelChart({ scans }: Props) {
  const [activeIndex, setActiveIndex] = useState(0);
  const data = buildPieData(scans);
  const hasData = data.length > 0;

  const onPieEnter = (_: any, index: number) => {
    setActiveIndex(index);
  };

  return (
    <div className="glass rounded-2xl p-6 h-[400px] flex flex-col relative overflow-hidden group">
      {/* Background Glow */}
      <div className="absolute -right-20 -top-20 h-40 w-40 rounded-full bg-secondary/10 blur-[50px] transition-all duration-500 group-hover:bg-secondary/20" />

      <div className="mb-4 relative z-10">
        <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
          Exposure Sources
          <span className="flex h-2 w-2 rounded-full bg-secondary animate-pulse" />
        </h3>
        <p className="text-sm text-muted-foreground">
          {hasData ? "Platforms where your username was found" : "No exposure detected yet"}
        </p>
      </div>

      {!hasData ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 relative z-10">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 ring-1 ring-primary/20">
            <ShieldCheck className="h-8 w-8 text-primary" />
          </div>
          <div className="text-center">
            <p className="font-semibold text-foreground">No Exposures Found</p>
            <p className="text-sm text-muted-foreground mt-1">
              Scan a username to see which platforms your data appears on.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 relative z-10">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <defs>
                {data.map((entry, index) => (
                  <filter id={`glow-${index}`} key={index}>
                    <feGaussianBlur stdDeviation="3" result="coloredBlur" />
                    <feMerge>
                      <feMergeNode in="coloredBlur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                ))}
              </defs>
              {/* @ts-ignore Recharts typing */}
              <Pie
                activeIndex={activeIndex}
                activeShape={renderActiveShape}
                onMouseEnter={onPieEnter}
                data={data}
                cx="50%"
                cy="50%"
                innerRadius={70}
                outerRadius={100}
                paddingAngle={5}
                dataKey="value"
                stroke="none"
                animationBegin={200}
                animationDuration={1000}
                animationEasing="ease-out"
              >
                {data.map((entry, index) => (
                  <Cell
                    key={`cell-${index}`}
                    fill={entry.color}
                    style={{ filter: `url(#glow-${index})` }}
                    className="transition-all duration-300"
                  />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: "rgba(10, 10, 10, 0.9)",
                  backdropFilter: "blur(12px)",
                  border: "1px solid rgba(255,255,255,0.05)",
                  borderRadius: "12px",
                  color: "#ffffff",
                }}
                itemStyle={{ color: "#ffffff" }}
                cursor={{ fill: "transparent" }}
              />
              <Legend
                verticalAlign="bottom"
                height={36}
                formatter={(value) => <span className="text-foreground text-sm font-medium">{value}</span>}
                iconType="circle"
              />
            </PieChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
