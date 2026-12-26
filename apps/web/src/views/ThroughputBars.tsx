/**
 * Stacked bars over time, one per served bucket: the drawing shared by the
 * session's Throughput panel and the Limits page (LIM-1). It draws what its
 * caller's model built and decides nothing; each caller words its own bars.
 */
import { formatTokens } from '../format';
import { utcMinuteLabel } from './session/throughput-model';

/** The drawing box; the SVG scales to its container through `viewBox`. */
const WIDTH = 640;
const HEIGHT = 200;
const LEFT = 56;
const TOP = 12;
const BOTTOM = 24;
const PLOT_WIDTH = WIDTH - LEFT - 8;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;

/** What a drawn series needs: the class that carries its colour. */
export interface BarSeries {
  readonly className: string;
}

export interface Bar {
  readonly at: string;
  /** Value per series, same order. */
  readonly values: readonly number[];
}

export function ThroughputBars<S extends BarSeries, B extends Bar>({
  chart,
  label,
  describedBy,
  barTitle,
}: {
  readonly chart: {
    readonly series: readonly S[];
    readonly bars: readonly B[];
    readonly max: number;
  };
  readonly label: string;
  readonly describedBy: string;
  /** The hover text of one band of one bar. */
  readonly barTitle: (bar: B, series: S, value: number) => string;
}) {
  const barWidth = PLOT_WIDTH / chart.bars.length;
  const gap = barWidth > 3 ? 1 : 0;
  // A chart of zeros still has an axis; it is drawn flat rather than divided by 0.
  const scale = chart.max > 0 ? PLOT_HEIGHT / chart.max : 0;
  const first = chart.bars[0];
  const last = chart.bars[chart.bars.length - 1];
  return (
    <svg
      role="img"
      aria-label={label}
      aria-describedby={describedBy}
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
      width="100%"
      className="throughput-chart"
    >
      <line
        className="throughput-axis"
        x1={LEFT}
        x2={LEFT + PLOT_WIDTH}
        y1={TOP + PLOT_HEIGHT}
        y2={TOP + PLOT_HEIGHT}
      />
      <text className="node-figures" x={LEFT - 6} y={TOP + 8} textAnchor="end">
        {formatTokens(chart.max)}
      </text>
      <text className="node-figures" x={LEFT - 6} y={TOP + PLOT_HEIGHT} textAnchor="end">
        0
      </text>
      {first !== undefined && last !== undefined && (
        <>
          <text className="node-figures" x={LEFT} y={HEIGHT - 6}>
            {utcMinuteLabel(first.at)}
          </text>
          <text className="node-figures" x={LEFT + PLOT_WIDTH} y={HEIGHT - 6} textAnchor="end">
            {utcMinuteLabel(last.at)}
          </text>
        </>
      )}
      {chart.series.map((series, seriesIndex) => (
        <g key={seriesIndex} className={series.className}>
          {chart.bars.map((bar, barIndex) => {
            const value = bar.values[seriesIndex] as number;
            if (!(value > 0)) return null;
            const below = bar.values.slice(0, seriesIndex).reduce((sum, other) => sum + other, 0);
            const height = Math.max(value * scale, 1);
            return (
              <rect
                key={barIndex}
                x={LEFT + barIndex * barWidth}
                y={TOP + PLOT_HEIGHT - below * scale - height}
                width={Math.max(barWidth - gap, 0.5)}
                height={height}
                fill="currentColor"
              >
                <title>{barTitle(bar, series, value)}</title>
              </rect>
            );
          })}
        </g>
      ))}
    </svg>
  );
}
