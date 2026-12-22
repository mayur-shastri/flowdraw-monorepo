import { describe, expect, it } from "vitest";
import {
  ICON_CATEGORIES,
  TECH_ICONS,
  getTechIcon,
  searchTechIcons,
  tintedSvg,
} from "./techIcons";

describe("tech icon registry", () => {
  it("has unique stable ids and loads every SVG", () => {
    const ids = TECH_ICONS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const def of TECH_ICONS) {
      expect(def.id).toMatch(/^[a-z0-9-]+$/);
      expect(def.name.length).toBeGreaterThan(0);
      expect(def.svg).toContain("<svg");
      expect(def.svg).toContain("viewBox");
      expect(ICON_CATEGORIES.some((c) => c.id === def.category)).toBe(true);
    }
  });

  it("covers every required category", () => {
    const present = new Set(TECH_ICONS.map((d) => d.category));
    for (const c of ICON_CATEGORIES) expect(present.has(c.id)).toBe(true);
  });

  it("covers the required technology surface", () => {
    const ids = new Set(TECH_ICONS.map((d) => d.id));
    for (const id of [
      "aws", "azure", "gcp",
      "postgresql", "mysql", "mongodb", "redis", "elasticsearch",
      "cassandra", "s3", "dynamodb", "sqlite",
      "docker", "kubernetes", "nginx",
      "load-balancer", "api-gateway", "cdn", "firewall", "dns",
      "kafka", "rabbitmq", "sqs", "sns", "pubsub", "event-bus",
      "nodejs", "react", "nextjs", "python", "java", "go", "spring", "express",
      "llm", "embedding", "vector-db", "ai-agent", "mcp-server", "retrieval",
      "client", "browser", "mobile", "microservice", "worker", "external",
    ]) {
      expect(ids.has(id)).toBe(true);
    }
  });

  it("getTechIcon never throws on unknown ids", () => {
    expect(getTechIcon("kafka")?.name).toBe("Kafka");
    expect(getTechIcon("nope")).toBeUndefined();
    expect(getTechIcon(undefined)).toBeUndefined();
  });
});

describe("searchTechIcons", () => {
  it("matches names, aliases, and categories with AND semantics", () => {
    expect(searchTechIcons("").length).toBe(TECH_ICONS.length);
    expect(searchTechIcons("kafka").map((d) => d.id)).toContain("kafka");
    expect(searchTechIcons("k8s").map((d) => d.id)).toContain("kubernetes");
    expect(searchTechIcons("queue").map((d) => d.id)).toEqual(
      expect.arrayContaining(["rabbitmq", "sqs"])
    );
    expect(searchTechIcons("amazon queue").map((d) => d.id)).toEqual(
      expect.arrayContaining(["sqs", "aws-sqs"])
    );
    expect(searchTechIcons("zzz-no-match")).toEqual([]);
  });

  it("is case-insensitive and tolerates extra whitespace", () => {
    expect(searchTechIcons("  KAFKA ").map((d) => d.id)).toContain("kafka");
  });

  it("finds generic symbols and original AWS artwork by common names", () => {
    expect(searchTechIcons("db cylinder")[0]).toMatchObject({ id: "database", mode: "stroke" });
    expect(searchTechIcons("eventbridge")[0]).toMatchObject({ id: "aws-eventbridge", mode: "original" });
    expect(searchTechIcons("rds")[0]).toMatchObject({ id: "aws-rds", mode: "original" });
  });
});

describe("tintedSvg", () => {
  it("wraps brand fills without duplicating attributes", () => {
    const out = tintedSvg(getTechIcon("docker")!, "#123456");
    expect(out).toContain('fill="#123456"');
    expect(out.match(/<svg/g)?.length).toBe(1);
  });

  it("substitutes currentColor in stroke glyphs", () => {
    const out = tintedSvg(getTechIcon("aws")!, "#123456");
    expect(out).toContain('stroke="#123456"');
    expect(out).not.toContain("currentColor");
  });

  it("retains the colors of official AWS icons", () => {
    const icon = getTechIcon("aws-rds")!;
    expect(tintedSvg(icon, "#123456")).toBe(icon.svg);
  });
});
