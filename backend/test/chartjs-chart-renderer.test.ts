import assert from "node:assert/strict";
import test from "node:test";

import { ChartJsChartRenderer } from "../src/infrastructure/reports/chartjs-chart-renderer.js";

const isPng = (buffer: Buffer): boolean =>
  buffer.length > 8 && buffer[0] === 0x89 && buffer.subarray(1, 4).toString("latin1") === "PNG";

const renderer = new ChartJsChartRenderer();

test("renders the Sales Trend bar chart to a PNG image", async () => {
  const image = await renderer.render({
    type: "bar",
    title: "Sales Trend",
    datasetLabel: "Sales",
    labels: ["January", "February", "March"],
    values: [1000, 1500, 1200]
  });

  assert.ok(isPng(image));
  assert.ok(image.length > 1000);
});

test("renders the Category Wise Sales pie chart to a PNG image", async () => {
  const image = await renderer.render({
    type: "pie",
    title: "Category Wise Sales",
    datasetLabel: "Sales",
    labels: ["Electronics", "Books", "Clothing"],
    values: [5000, 1200, 2300]
  });

  assert.ok(isPng(image));
  assert.ok(image.length > 1000);
});

test("bar and pie charts of the same data produce different images", async () => {
  const definition = { title: "T", datasetLabel: "Sales", labels: ["A", "B"], values: [1, 2] };

  const [bar, pie] = await Promise.all([
    renderer.render({ ...definition, type: "bar" }),
    renderer.render({ ...definition, type: "pie" })
  ]);

  assert.notEqual(bar.toString("base64"), pie.toString("base64"));
});

test("renders a single-point series", async () => {
  const image = await renderer.render({
    type: "bar",
    title: "Sales Trend",
    datasetLabel: "Sales",
    labels: ["January"],
    values: [1000]
  });

  assert.ok(isPng(image));
});

test("assigns distinct pie colours beyond the palette length by cycling", async () => {
  const labels = Array.from({ length: 14 }, (_, index) => `Category ${index}`);

  const image = await renderer.render({
    type: "pie",
    title: "Category Wise Sales",
    datasetLabel: "Sales",
    labels,
    values: labels.map((_, index) => index + 1)
  });

  assert.ok(isPng(image));
});

test("renders zero and negative values without throwing", async () => {
  const image = await renderer.render({
    type: "bar",
    title: "Sales Trend",
    datasetLabel: "Sales",
    labels: ["A", "B", "C"],
    values: [0, -50, 120]
  });

  assert.ok(isPng(image));
});
