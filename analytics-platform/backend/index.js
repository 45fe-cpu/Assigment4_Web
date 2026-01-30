const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

// 1) Подключение к MongoDB
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/analytics_platform";

mongoose
  .connect(MONGO_URI)
  .then(() => console.log("✅ MongoDB connected"))
  .catch((err) => {
    console.error("❌ MongoDB connect error:", err.message);
    process.exit(1);
  });

// 2) Schema + Model
const measurementSchema = new mongoose.Schema(
  {
    timestamp: { type: Date, required: true, index: true },
    field1: { type: Number },
    field2: { type: Number },
    field3: { type: Number },
  },
  { versionKey: false }
);

const Measurement = mongoose.model("Measurement", measurementSchema);

// 3) Утилиты валидации
const ALLOWED_FIELDS = new Set(["field1", "field2", "field3"]);

function parseISODate(d) {
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function stdDev(values) {
  if (!values.length) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

// 4) Endpoint: time-series
// GET /api/measurements?field=field1&start_date=YYYY-MM-DD&end_date=YYYY-MM-DD
app.get("/api/measurements", async (req, res) => {
  try {
    const { field, start_date, end_date } = req.query;

    if (!field || !ALLOWED_FIELDS.has(field)) {
      return res.status(400).json({ error: "Invalid or missing field. Use field1/field2/field3." });
    }

    const start = start_date ? parseISODate(start_date) : null;
    const end = end_date ? parseISODate(end_date) : null;

    if ((start_date && !start) || (end_date && !end)) {
      return res.status(400).json({ error: "Invalid date format. Use YYYY-MM-DD." });
    }

    const query = {};
    if (start || end) query.timestamp = {};
    if (start) query.timestamp.$gte = start;
    if (end) query.timestamp.$lte = end;

    // только выбранное поле + timestamp
    const docs = await Measurement.find(query)
      .sort({ timestamp: 1 })
      .select({ timestamp: 1, [field]: 1, _id: 0 });

    if (!docs.length) {
      return res.status(404).json({ error: "No data found in the specified range." });
    }

    // убрать записи где выбранное поле отсутствует
    const cleaned = docs.filter((d) => typeof d[field] === "number");

    if (!cleaned.length) {
      return res.status(404).json({ error: "No numeric values for selected field in the specified range." });
    }

    res.json(cleaned);
  } catch (e) {
    res.status(500).json({ error: "Server error", details: e.message });
  }
});

// 5) Endpoint: metrics
// GET /api/measurements/metrics?field=field2&start_date=YYYY-MM-DD&end_date=YYYY-MM-DD
app.get("/api/measurements/metrics", async (req, res) => {
  try {
    const { field, start_date, end_date } = req.query;

    if (!field || !ALLOWED_FIELDS.has(field)) {
      return res.status(400).json({ error: "Invalid or missing field. Use field1/field2/field3." });
    }

    const start = start_date ? parseISODate(start_date) : null;
    const end = end_date ? parseISODate(end_date) : null;

    if ((start_date && !start) || (end_date && !end)) {
      return res.status(400).json({ error: "Invalid date format. Use YYYY-MM-DD." });
    }

    const query = {};
    if (start || end) query.timestamp = {};
    if (start) query.timestamp.$gte = start;
    if (end) query.timestamp.$lte = end;

    const docs = await Measurement.find(query).select({ [field]: 1, _id: 0 });

    const values = docs.map((d) => d[field]).filter((v) => typeof v === "number");

    if (!values.length) {
      return res.status(404).json({ error: "No data found for metrics." });
    }

    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const sd = stdDev(values);

    res.json({
      avg: Number(avg.toFixed(3)),
      min: Number(min.toFixed(3)),
      max: Number(max.toFixed(3)),
      stdDev: Number(sd.toFixed(3)),
      count: values.length,
    });
  } catch (e) {
    res.status(500).json({ error: "Server error", details: e.message });
  }
});

// 6) Seed endpoint (одноразово удобно) — можно удалить после наполнения
app.post("/api/seed", async (req, res) => {
  try {
    const now = new Date();
    const data = [];
    for (let i = 0; i < 48; i++) {
      const t = new Date(now.getTime() - (48 - i) * 60 * 60 * 1000); // последние 48 часов
      data.push({
        timestamp: t,
        field1: 18 + Math.random() * 10,
        field2: 30 + Math.random() * 20,
        field3: 400 + Math.random() * 150,
      });
    }
    await Measurement.insertMany(data);
    res.json({ ok: true, inserted: data.length });
  } catch (e) {
    res.status(500).json({ error: "Seed failed", details: e.message });
  }
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(` Backend running on http://localhost:${PORT}`));
