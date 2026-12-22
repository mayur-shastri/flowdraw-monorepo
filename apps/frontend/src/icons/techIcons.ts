/**
 * Technology component library: stable ids, categories, aliases, and artwork.
 *
 * Brand artwork comes from Simple Icons v15.22.0 (CC0 1.0 Universal, vendored
 * under src/assets/tech-icons), the AWS Architecture Icons package, and
 * upstream project artwork. Generic glyphs are original FlowDraw artwork.
 * See docs/ICONS.md for sources, licensing, and how to add an icon.
 *
 * The `id` is the stable, serializable identity of a component: it is stored
 * on IconElement.icon, survives save/load/undo/collab, and must never be
 * reused for a different technology.
 */

export type IconCategory =
  | "cloud"
  | "database"
  | "infrastructure"
  | "messaging"
  | "language"
  | "ai"
  | "generic";

export const ICON_CATEGORIES: Array<{ id: IconCategory; label: string }> = [
  { id: "cloud", label: "Cloud providers" },
  { id: "database", label: "Databases & storage" },
  { id: "infrastructure", label: "Infrastructure" },
  { id: "messaging", label: "Messaging" },
  { id: "language", label: "Languages & frameworks" },
  { id: "ai", label: "AI infrastructure" },
  { id: "generic", label: "Generic components" },
];

export interface TechIconDef {
  /** Stable serializable identity. Never reuse for another technology. */
  id: string;
  /** Display name shown in the library and used as the default label. */
  name: string;
  /** Extra search terms (service names, abbreviations, former names). */
  aliases: string[];
  category: IconCategory;
  /** Raw SVG markup (24x24). Brand icons fill with `fill`; originals stroke. */
  svg: string;
  /** Preserve supplied colors for official service artwork. */
  mode: "fill" | "stroke" | "original";
  /**
   * Suggested element stroke color applied at creation. Brand hex for brand
   * marks; slate for originals (recolorable by the user afterwards).
   */
  brandColor: string;
}

// Vite inlines every glyph at build time: no runtime fetch, works offline,
// cacheable with the bundle.
const modules = import.meta.glob<string>("../assets/tech-icons/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

const raw = (file: string): string => {
  const key = `../assets/tech-icons/${file}.svg`;
  const svg = modules[key];
  if (!svg) throw new Error(`Tech icon SVG missing: ${file}`);
  // The standalone export embeds some icons as encoded SVG. Normalize the
  // source first so checkout line endings cannot change the generated file.
  return svg.replace(/\r\n/g, "\n");
};

interface DefInput {
  id: string;
  name: string;
  aliases?: string[];
  category: IconCategory;
  file: string;
  mode?: TechIconDef["mode"];
  brandColor?: string;
}

const SLATE = "#334155";

const defs: DefInput[] = [
  // Official service marks use their source colors.
  { id: "aws-route53", name: "Amazon Route 53", file: "aws-route53", category: "infrastructure", aliases: ["dns","route53"], mode: "original" },
  { id: "aws-global-accelerator", name: "AWS Global Accelerator", file: "aws-global-accelerator", category: "infrastructure", aliases: ["anycast","udp","edge"], mode: "original" },
  { id: "aws-cloudfront", name: "Amazon CloudFront", file: "aws-cloudfront", category: "infrastructure", aliases: ["cdn","edge cache"], mode: "original" },
  { id: "aws-s3", name: "Amazon S3", file: "aws-s3", category: "database", aliases: ["bucket","object storage"], mode: "original" },
  { id: "aws-apigateway", name: "Amazon API Gateway", file: "aws-apigateway", category: "infrastructure", aliases: ["aws","ingress"], mode: "original" },
  { id: "aws-cognito", name: "Amazon Cognito", file: "aws-cognito", category: "infrastructure", aliases: ["identity","authentication"], mode: "original" },
  { id: "aws-eks", name: "Amazon EKS", file: "aws-eks", category: "infrastructure", aliases: ["elastic kubernetes service"], mode: "original" },
  { id: "aws-dynamodb", name: "Amazon DynamoDB", file: "aws-dynamodb", category: "database", aliases: ["nosql"], mode: "original" },
  { id: "aws-redshift", name: "Amazon Redshift", file: "aws-redshift", category: "database", aliases: ["warehouse"], mode: "original" },
  { id: "aws-rds", name: "Amazon RDS", file: "aws-rds", category: "database", aliases: ["relational database service", "managed database"], mode: "original" },
  { id: "aws-aurora", name: "Amazon Aurora", file: "aws-aurora", category: "database", aliases: ["aurora serverless", "relational database"], mode: "original" },
  { id: "aws-eventbridge", name: "Amazon EventBridge", file: "aws-eventbridge", category: "messaging", aliases: ["event bus", "event routing", "event bridge"], mode: "original" },
  { id: "aws-sqs", name: "Amazon SQS", file: "aws-sqs", category: "messaging", aliases: ["simple queue service", "message queue"], mode: "original" },
  { id: "aws-sns", name: "Amazon SNS", file: "aws-sns", category: "messaging", aliases: ["simple notification service", "pubsub", "fan-out"], mode: "original" },
  { id: "aws-step-functions", name: "AWS Step Functions", file: "aws-step-functions", category: "infrastructure", aliases: ["workflow", "state machine", "orchestration"], mode: "original" },
  { id: "aws-lambda", name: "AWS Lambda", file: "aws-lambda", category: "infrastructure", aliases: ["serverless", "function", "faas"], mode: "original" },
  { id: "aws-ec2", name: "Amazon EC2", file: "aws-ec2", category: "infrastructure", aliases: ["compute", "instance", "virtual machine"], mode: "original" },
  { id: "aws-cloudwatch", name: "Amazon CloudWatch", file: "aws-cloudwatch", category: "infrastructure", aliases: ["logging", "metrics", "monitoring"], mode: "original" },
  { id: "aws-elb", name: "AWS Elastic Load Balancing", file: "aws-elb", category: "infrastructure", aliases: ["elb", "alb", "nlb", "load balancer"], mode: "original" },
  { id: "agones", name: "Agones", file: "agones", category: "infrastructure", aliases: ["kubernetes","game servers","multiplayer"], mode: "original" },
  { id: "opentelemetry", name: "OpenTelemetry", file: "opentelemetry", category: "infrastructure", aliases: ["otel","collector","metrics"], mode: "original" },

  // Cloud providers
  { id: "aws", name: "AWS", aliases: ["amazon", "amazon web services", "ec2"], category: "cloud", file: "aws", mode: "stroke" },
  { id: "azure", name: "Microsoft Azure", aliases: ["microsoft", "azure"], category: "cloud", file: "azure", mode: "stroke" },
  { id: "gcp", name: "Google Cloud", aliases: ["google", "gcp", "gce"], category: "cloud", file: "googlecloud", brandColor: "#4285F4" },

  // Databases & storage
  { id: "postgresql", name: "PostgreSQL", aliases: ["postgres", "psql", "sql"], category: "database", file: "postgresql", brandColor: "#4169E1" },
  { id: "mysql", name: "MySQL", aliases: ["sql"], category: "database", file: "mysql", brandColor: "#4479A1" },
  { id: "mongodb", name: "MongoDB", aliases: ["mongo", "nosql"], category: "database", file: "mongodb", brandColor: "#47A248" },
  { id: "redis", name: "Redis", aliases: ["cache", "kv"], category: "database", file: "redis", brandColor: "#FF4438" },
  { id: "elasticsearch", name: "Elasticsearch", aliases: ["elastic", "search"], category: "database", file: "elasticsearch", brandColor: "#005571" },
  { id: "cassandra", name: "Cassandra", aliases: ["apache cassandra", "nosql"], category: "database", file: "apachecassandra", brandColor: "#1287B1" },
  { id: "sqlite", name: "SQLite", aliases: ["sqlite", "embedded db"], category: "database", file: "sqlite", brandColor: "#003B57" },
  { id: "s3", name: "S3", aliases: ["amazon s3", "object storage", "bucket"], category: "database", file: "s3", mode: "stroke" },
  { id: "dynamodb", name: "DynamoDB", aliases: ["amazon dynamodb", "dynamo", "nosql"], category: "database", file: "dynamodb", mode: "stroke" },

  // Infrastructure
  { id: "docker", name: "Docker", aliases: ["container"], category: "infrastructure", file: "docker", brandColor: "#2496ED" },
  { id: "kubernetes", name: "Kubernetes", aliases: ["k8s", "kubes", "cluster", "orchestration"], category: "infrastructure", file: "kubernetes", brandColor: "#326CE5" },
  { id: "nginx", name: "NGINX", aliases: ["reverse proxy", "web server"], category: "infrastructure", file: "nginx", brandColor: "#009639" },
  { id: "envoy", name: "Envoy", aliases: ["proxy", "service mesh", "sidecar"], category: "infrastructure", file: "envoyproxy", brandColor: "#AC6199" },
  { id: "prometheus", name: "Prometheus", aliases: ["metrics", "monitoring"], category: "infrastructure", file: "prometheus", brandColor: "#E6522C" },
  { id: "grafana", name: "Grafana", aliases: ["dashboards", "monitoring"], category: "infrastructure", file: "grafana", brandColor: "#F46800" },
  { id: "terraform", name: "Terraform", aliases: ["iac", "provisioning"], category: "infrastructure", file: "terraform", brandColor: "#7B42BC" },
  { id: "cloudflare", name: "Cloudflare", aliases: ["cdn", "dns", "edge"], category: "infrastructure", file: "cloudflare", brandColor: "#F6821F" },
  { id: "load-balancer", name: "Load balancer", aliases: ["lb", "elb", "alb", "haproxy", "balance"], category: "infrastructure", file: "load-balancer", mode: "stroke" },
  { id: "api-gateway", name: "API gateway", aliases: ["gateway", "api gw", "ingress"], category: "infrastructure", file: "api-gateway", mode: "stroke" },
  { id: "firewall", name: "Firewall", aliases: ["waf", "security group", "filter"], category: "infrastructure", file: "firewall", mode: "stroke" },
  { id: "dns", name: "DNS", aliases: ["domain", "route53", "nameserver"], category: "infrastructure", file: "dns", mode: "stroke" },
  { id: "cdn", name: "CDN", aliases: ["content delivery", "edge cache", "static assets"], category: "infrastructure", file: "cdn", mode: "stroke" },

  // Messaging
  { id: "kafka", name: "Kafka", aliases: ["apache kafka", "streaming", "event log"], category: "messaging", file: "apachekafka", brandColor: "#231F20" },
  { id: "rabbitmq", name: "RabbitMQ", aliases: ["rabbit", "amqp", "queue"], category: "messaging", file: "rabbitmq", brandColor: "#FF6600" },
  { id: "pubsub", name: "Pub/Sub", aliases: ["google pubsub", "google cloud pub/sub", "topic"], category: "messaging", file: "googlepubsub", brandColor: "#4285F4" },
  { id: "sqs", name: "SQS", aliases: ["amazon sqs", "queue", "simple queue"], category: "messaging", file: "sqs", mode: "stroke" },
  { id: "sns", name: "SNS", aliases: ["amazon sns", "notification", "fan-out", "fanout"], category: "messaging", file: "sns", mode: "stroke" },
  { id: "event-bus", name: "Event bus", aliases: ["eventbridge", "bus", "events"], category: "messaging", file: "event-bus", mode: "stroke" },

  // Languages & frameworks
  { id: "nodejs", name: "Node.js", aliases: ["node", "javascript runtime"], category: "language", file: "nodedotjs", brandColor: "#5FA04E" },
  { id: "react", name: "React", aliases: ["reactjs", "frontend", "ui library"], category: "language", file: "react", brandColor: "#61DAFB" },
  { id: "nextjs", name: "Next.js", aliases: ["next", "react framework"], category: "language", file: "nextdotjs", brandColor: "#000000" },
  { id: "python", name: "Python", aliases: ["py", "django", "flask", "fastapi"], category: "language", file: "python", brandColor: "#3776AB" },
  { id: "java", name: "Java", aliases: ["jvm", "openjdk", "spring boot"], category: "language", file: "openjdk" },
  { id: "go", name: "Go", aliases: ["golang"], category: "language", file: "go", brandColor: "#00ADD8" },
  { id: "spring", name: "Spring Boot", aliases: ["spring", "springboot", "java framework"], category: "language", file: "springboot", brandColor: "#6DB33F" },
  { id: "express", name: "Express", aliases: ["expressjs", "node framework", "api"], category: "language", file: "express", brandColor: "#000000" },

  // AI infrastructure
  { id: "llm", name: "LLM", aliases: ["large language model", "gpt", "model", "foundation model"], category: "ai", file: "llm", mode: "stroke" },
  { id: "embedding", name: "Embedding model", aliases: ["embeddings", "vectors", "encoder"], category: "ai", file: "embedding", mode: "stroke" },
  { id: "vector-db", name: "Vector database", aliases: ["vectordb", "pinecone", "weaviate", "qdrant", "similarity search"], category: "ai", file: "vector-db", mode: "stroke" },
  { id: "ai-agent", name: "AI agent", aliases: ["agent", "assistant", "copilot"], category: "ai", file: "ai-agent", mode: "stroke" },
  { id: "mcp-server", name: "MCP server", aliases: ["mcp", "model context protocol", "tool server"], category: "ai", file: "mcp-server", mode: "stroke" },
  { id: "retrieval", name: "Retrieval pipeline", aliases: ["rag", "retrieval augmented generation", "rerank", "chunking"], category: "ai", file: "retrieval", mode: "stroke" },

  // Generic architectural components
  { id: "database", name: "Database", file: "database", category: "generic", aliases: ["db", "cylinder", "datastore"], mode: "stroke" },
  { id: "cache", name: "Cache", file: "cache", category: "generic", aliases: ["in-memory", "key value"], mode: "stroke" },
  { id: "message-queue", name: "Message queue", file: "message-queue", category: "generic", aliases: ["broker", "buffer", "fifo"], mode: "stroke" },
  { id: "object-storage", name: "Object storage", file: "object-storage", category: "generic", aliases: ["bucket", "blob storage"], mode: "stroke" },
  { id: "server", name: "Server", file: "server", category: "generic", aliases: ["host", "compute", "vm", "machine"], mode: "stroke" },
  { id: "client", name: "Client", aliases: ["desktop", "laptop", "device", "workstation"], category: "generic", file: "client", mode: "stroke" },
  { id: "browser", name: "Browser", aliases: ["web", "frontend", "spa"], category: "generic", file: "browser", mode: "stroke" },
  { id: "mobile", name: "Mobile app", aliases: ["phone", "ios", "android", "app"], category: "generic", file: "mobile", mode: "stroke" },
  { id: "microservice", name: "Microservice", aliases: ["service", "api service", "backend"], category: "generic", file: "microservice", mode: "stroke" },
  { id: "worker", name: "Worker", aliases: ["job", "cron", "background task", "consumer"], category: "generic", file: "worker", mode: "stroke" },
  { id: "external", name: "External service", aliases: ["third party", "3rd party", "saas", "partner", "vendor"], category: "generic", file: "external", mode: "stroke" },
  { id: "deploy-box", name: "Deployment unit", aliases: ["container", "pod", "deployment", "host", "vm", "server"], category: "generic", file: "deploy-box", mode: "stroke" },
];

function buildIcon(input: DefInput): TechIconDef {
  return {
    id: input.id,
    name: input.name,
    aliases: input.aliases ?? [],
    category: input.category,
    svg: raw(input.file),
    mode: input.mode ?? "fill",
    brandColor: input.brandColor ?? SLATE,
  };
}

export const TECH_ICONS: TechIconDef[] = defs.map(buildIcon);

const byId = new Map<string, TechIconDef>(TECH_ICONS.map((d) => [d.id, d]));

/** Look up an icon by stable id. Unknown ids return undefined (never throw). */
export function getTechIcon(id: string | undefined): TechIconDef | undefined {
  if (!id) return undefined;
  return byId.get(id);
}

/**
 * Token search over name, id, aliases, and category label. Every token must
 * match somewhere (AND semantics); matches are ranked name-first.
 */
export function searchTechIcons(query: string): TechIconDef[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return TECH_ICONS;
  const scored: Array<{ def: TechIconDef; score: number }> = [];
  for (const def of TECH_ICONS) {
    const hay = `${def.name} ${def.id} ${def.aliases.join(" ")} ${def.category}`.toLowerCase();
    if (!tokens.every((t) => hay.includes(t))) continue;
    const name = def.name.toLowerCase();
    const score =
      tokens.filter((t) => name.includes(t)).length * 2 +
      tokens.filter((t) => def.id.includes(t)).length;
    scored.push({ def, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.def.name.localeCompare(b.def.name))
    .map((s) => s.def);
}

/** Tint an icon's SVG for canvas <img> use and sidebar previews. */
export function tintedSvg(def: TechIconDef, color: string): string {
  if (def.mode === "original") return def.svg;
  if (def.mode === "stroke") {
    // Originals declare stroke="currentColor": substitute, never duplicate.
    return def.svg.replace(/stroke="currentColor"/g, `stroke="${color}"`);
  }
  return def.svg
    .replace(/<svg([^>]*)>/, `<svg$1><g fill="${color}">`)
    .replace(/<\/svg>$/, "</g></svg>");
}

export function iconDataUrl(def: TechIconDef, color = def.brandColor): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(tintedSvg(def, color))}`;
}
