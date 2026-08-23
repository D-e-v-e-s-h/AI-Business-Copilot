import { ChartJSNodeCanvas } from "chartjs-node-canvas";

import type { ChartDefinition, ChartRendererPort } from "../../modules/reports/domain/ports/chart-renderer.js";

const CHART_WIDTH = 900;
const CHART_HEIGHT = 480;

/**
 * A fixed categorical palette for pie slices. Chart.js applies no default
 * colours to a dataset, so without this every slice would render identically.
 */
const PIE_COLOURS = [
  "#2563eb",
  "#16a34a",
  "#f59e0b",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
  "#ea580c",
  "#4f46e5"
];

const BAR_COLOUR = "#2563eb";

/**
 * Server-side chart rendering with the frozen stack: Chart.js for the chart
 * definition, chartjs-node-canvas for rasterising it to a PNG the PDF embeds.
 *
 * The canvas is created once and reused — construction compiles a font/canvas
 * context, which is expensive per call.
 */
export class ChartJsChartRenderer implements ChartRendererPort {
  private readonly canvas: ChartJSNodeCanvas;

  public constructor() {
    this.canvas = new ChartJSNodeCanvas({ width: CHART_WIDTH, height: CHART_HEIGHT, backgroundColour: "#ffffff" });
  }

  public async render(definition: ChartDefinition): Promise<Buffer> {
    const isPie = definition.type === "pie";

    return this.canvas.renderToBuffer({
      type: definition.type,
      data: {
        labels: definition.labels,
        datasets: [
          {
            label: definition.datasetLabel,
            data: definition.values,
            backgroundColor: isPie
              ? definition.labels.map((_, index) => PIE_COLOURS[index % PIE_COLOURS.length])
              : BAR_COLOUR,
            borderWidth: isPie ? 1 : 0,
            borderColor: "#ffffff"
          }
        ]
      },
      options: {
        responsive: false,
        animation: false,
        plugins: {
          title: { display: true, text: definition.title, font: { size: 18 } },
          legend: { display: isPie, position: "right" }
        },
        scales: isPie ? undefined : { y: { beginAtZero: true } }
      }
    });
  }
}
