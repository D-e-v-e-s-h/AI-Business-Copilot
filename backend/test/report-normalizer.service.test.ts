import assert from "node:assert/strict";
import test from "node:test";

import { TOP_PRODUCTS_LIMIT } from "../src/modules/reports/domain/entities/report.entity.js";
import {
  normalizeCategoryWiseSales,
  normalizeLowStockProducts,
  normalizeSalesTrend,
  normalizeTopProducts
} from "../src/modules/reports/domain/services/report-normalizer.service.js";

test("normalizeSalesTrend - maps a flat array through the configured label/value fields", () => {
  const response = [
    { month: "January", total_sales: 1000 },
    { month: "February", total_sales: 1500 }
  ];

  const result = normalizeSalesTrend(response, { labelField: "month", valueField: "total_sales" });

  assert.equal(result.status, "AVAILABLE");
  assert(result.status === "AVAILABLE");
  assert.deepEqual(result.rows, [
    { label: "January", value: 1000 },
    { label: "February", value: 1500 }
  ]);
});

test("normalizeSalesTrend - maps a nested response through dotted field paths", () => {
  const response = { data: [{ month: "March", total_sales: "2400.50" }] };

  const result = normalizeSalesTrend(response, { labelField: "data.month", valueField: "data.total_sales" });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(result.rows, [{ label: "March", value: 2400.5 }]);
});

test("normalizeSalesTrend - reads only the configured fields and ignores every other field", () => {
  const response = [{ month: "April", total_sales: 10, revenue: 999, profit: 888 }];

  const result = normalizeSalesTrend(response, { labelField: "month", valueField: "total_sales" });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(result.rows, [{ label: "April", value: 10 }]);
});

test("normalizeSalesTrend - becomes unavailable when the configured field does not exist", () => {
  const result = normalizeSalesTrend([{ month: "May", total: 10 }], {
    labelField: "month",
    valueField: "total_sales"
  });

  assert.equal(result.status, "UNAVAILABLE");
});

test("normalizeSalesTrend - becomes unavailable when a value has an invalid type", () => {
  const result = normalizeSalesTrend([{ month: "May", total_sales: "not-a-number" }], {
    labelField: "month",
    valueField: "total_sales"
  });

  assert.equal(result.status, "UNAVAILABLE");
});

test("normalizeSalesTrend - fails the whole section when any single row is unreadable, rather than dropping it", () => {
  const response = [
    { month: "January", total_sales: 100 },
    { month: "February", total_sales: null },
    { month: "March", total_sales: 300 }
  ];

  const result = normalizeSalesTrend(response, { labelField: "month", valueField: "total_sales" });

  assert.equal(result.status, "UNAVAILABLE");
  assert(result.status === "UNAVAILABLE");
  assert.match(result.reason, /Row 1/);
});

test("normalizeSalesTrend - becomes unavailable when the response contains no rows", () => {
  const result = normalizeSalesTrend([], { labelField: "month", valueField: "total_sales" });

  assert.equal(result.status, "UNAVAILABLE");
  assert(result.status === "UNAVAILABLE");
  assert.match(result.reason, /no rows/);
});

test("normalizeSalesTrend - becomes unavailable when the response is not a list of rows", () => {
  for (const response of [null, undefined, 42, "text", { data: { month: "x", total_sales: 1 } }]) {
    const result = normalizeSalesTrend(response, { labelField: "month", valueField: "total_sales" });

    assert.equal(result.status, "UNAVAILABLE");
  }
});

test("normalizeCategoryWiseSales - maps categories through the configured fields", () => {
  const response = { results: [{ category: "Electronics", amount: 5000 }, { category: "Books", amount: 1200 }] };

  const result = normalizeCategoryWiseSales(response, {
    labelField: "results.category",
    valueField: "results.amount"
  });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(result.rows, [
    { label: "Electronics", value: 5000 },
    { label: "Books", value: 1200 }
  ]);
});

test("normalizeTopProducts - sorts by the mapped valueField descending and takes the highest five", () => {
  const response = Array.from({ length: 8 }, (_, index) => ({
    productName: `Product ${index + 1}`,
    unitsSold: 100 - index
  }));

  const result = normalizeTopProducts(response, { nameField: "productName", valueField: "unitsSold" });

  assert(result.status === "AVAILABLE");
  assert.equal(result.rows.length, TOP_PRODUCTS_LIMIT);
  assert.deepEqual(
    result.rows.map((row) => row.name),
    ["Product 1", "Product 2", "Product 3", "Product 4", "Product 5"]
  );
});

test("normalizeTopProducts - ranks an unsorted API response rather than trusting its order", () => {
  const response = [
    { productName: "Low", unitsSold: 1 },
    { productName: "Highest", unitsSold: 999 },
    { productName: "Middle", unitsSold: 50 }
  ];

  const result = normalizeTopProducts(response, { nameField: "productName", valueField: "unitsSold" });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(result.rows, [
    { name: "Highest", value: 999 },
    { name: "Middle", value: 50 },
    { name: "Low", value: 1 }
  ]);
});

test("normalizeTopProducts - selects the highest five from an unsorted response, discarding lower values", () => {
  const response = [
    { productName: "D", unitsSold: 40 },
    { productName: "F", unitsSold: 10 },
    { productName: "A", unitsSold: 90 },
    { productName: "G", unitsSold: 5 },
    { productName: "C", unitsSold: 60 },
    { productName: "B", unitsSold: 80 },
    { productName: "E", unitsSold: 20 }
  ];

  const result = normalizeTopProducts(response, { nameField: "productName", valueField: "unitsSold" });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(
    result.rows.map((row) => row.name),
    ["A", "B", "C", "D", "E"]
  );
  assert.ok(!result.rows.some((row) => row.name === "F" || row.name === "G"));
});

test("normalizeTopProducts - ranks numeric-string values correctly rather than lexicographically", () => {
  const response = [
    { productName: "Nine", unitsSold: "9" },
    { productName: "Eighty", unitsSold: "80" },
    { productName: "OneHundred", unitsSold: "100" }
  ];

  const result = normalizeTopProducts(response, { nameField: "productName", valueField: "unitsSold" });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(
    result.rows.map((row) => row.name),
    ["OneHundred", "Eighty", "Nine"]
  );
});

test("normalizeTopProducts - ties keep the API's original order, so ranking is deterministic", () => {
  const response = [
    { productName: "First", unitsSold: 10 },
    { productName: "Second", unitsSold: 10 },
    { productName: "Third", unitsSold: 10 }
  ];

  const result = normalizeTopProducts(response, { nameField: "productName", valueField: "unitsSold" });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(
    result.rows.map((row) => row.name),
    ["First", "Second", "Third"]
  );
});

test("normalizeTopProducts - ranks negative and zero values correctly", () => {
  const response = [
    { productName: "Negative", unitsSold: -5 },
    { productName: "Zero", unitsSold: 0 },
    { productName: "Positive", unitsSold: 3 }
  ];

  const result = normalizeTopProducts(response, { nameField: "productName", valueField: "unitsSold" });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(
    result.rows.map((row) => row.name),
    ["Positive", "Zero", "Negative"]
  );
});

test("normalizeTopProducts - does not mutate the caller's response array", () => {
  const response = [
    { productName: "Low", unitsSold: 1 },
    { productName: "High", unitsSold: 999 }
  ];
  const snapshot = JSON.stringify(response);

  normalizeTopProducts(response, { nameField: "productName", valueField: "unitsSold" });

  assert.equal(JSON.stringify(response), snapshot);
});

test("normalizeTopProducts - other sections are not reordered by the Top 5 rule", () => {
  const response = [
    { month: "January", total_sales: 10 },
    { month: "February", total_sales: 999 }
  ];

  const result = normalizeSalesTrend(response, { labelField: "month", valueField: "total_sales" });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(
    result.rows.map((row) => row.label),
    ["January", "February"]
  );
});

test("normalizeTopProducts - returns fewer than five rows when the API returned fewer", () => {
  const result = normalizeTopProducts([{ productName: "Only", unitsSold: 5 }], {
    nameField: "productName",
    valueField: "unitsSold"
  });

  assert(result.status === "AVAILABLE");
  assert.equal(result.rows.length, 1);
});

test("normalizeLowStockProducts - maps every row with no limit applied", () => {
  const response = Array.from({ length: 7 }, (_, index) => ({ sku: `SKU-${index}`, quantity: index }));

  const result = normalizeLowStockProducts(response, { nameField: "sku", stockField: "quantity" });

  assert(result.status === "AVAILABLE");
  assert.equal(result.rows.length, 7);
  assert.deepEqual(result.rows[0], { name: "SKU-0", stock: 0 });
});

test("normalizeLowStockProducts - accepts a numeric product name and a stock level of zero", () => {
  const result = normalizeLowStockProducts([{ sku: 4451, quantity: 0 }], {
    nameField: "sku",
    stockField: "quantity"
  });

  assert(result.status === "AVAILABLE");
  assert.deepEqual(result.rows, [{ name: "4451", stock: 0 }]);
});

test("normalizeLowStockProducts - becomes unavailable when the stock field is unreadable", () => {
  const result = normalizeLowStockProducts([{ sku: "SKU-1", quantity: { value: 3 } }], {
    nameField: "sku",
    stockField: "quantity"
  });

  assert.equal(result.status, "UNAVAILABLE");
});
