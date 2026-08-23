/**
 * A chart described in domain terms. The Chart.js configuration is built in
 * infrastructure — domain code never imports chart.js or chartjs-node-canvas.
 */
export type ChartDefinition = {
  type: "bar" | "pie";
  title: string;
  /** Series name shown in the legend / tooltip. */
  datasetLabel: string;
  labels: string[];
  values: number[];
};

/** Renders a chart to a PNG image buffer for embedding in the PDF. */
export interface ChartRendererPort {
  render(definition: ChartDefinition): Promise<Buffer>;
}
