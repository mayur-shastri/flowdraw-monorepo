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

export interface ComponentDefinition {
  id: string;
  name: string;
  aliases?: readonly string[];
  category: IconCategory;
  description?: string;
  /** Optional stable identity shared by an older artwork variant. */
  technologyId?: string;
  capabilities?: readonly string[];
  properties?: Readonly<Record<string, { type: "string" | "number" | "boolean"; required?: boolean }>>;
  artwork?: { file: string; mode?: "fill" | "stroke" | "original"; brandColor?: string };
}

export const componentDefinitions: readonly ComponentDefinition[] = [
  // Official service marks use their source colors.
  { id: "aws-route53", name: "Amazon Route 53", category: "infrastructure", aliases: ["dns","route53"], artwork: { file: "aws-route53", mode: "original" } },
  { id: "aws-global-accelerator", name: "AWS Global Accelerator", category: "infrastructure", aliases: ["anycast","udp","edge"], artwork: { file: "aws-global-accelerator", mode: "original" } },
  { id: "aws-cloudfront", name: "Amazon CloudFront", category: "infrastructure", aliases: ["cdn","edge cache"], artwork: { file: "aws-cloudfront", mode: "original" } },
  { id: "aws-s3", name: "Amazon S3", category: "database", aliases: ["bucket","object storage"], artwork: { file: "aws-s3", mode: "original" } },
  { id: "aws-apigateway", name: "Amazon API Gateway", category: "infrastructure", aliases: ["aws","ingress"], artwork: { file: "aws-apigateway", mode: "original" } },
  { id: "aws-cognito", name: "Amazon Cognito", category: "infrastructure", aliases: ["identity","authentication"], artwork: { file: "aws-cognito", mode: "original" } },
  { id: "aws-eks", name: "Amazon EKS", category: "infrastructure", aliases: ["elastic kubernetes service"], artwork: { file: "aws-eks", mode: "original" } },
  { id: "aws-dynamodb", name: "Amazon DynamoDB", category: "database", aliases: ["nosql"], artwork: { file: "aws-dynamodb", mode: "original" } },
  { id: "aws-redshift", name: "Amazon Redshift", category: "database", aliases: ["warehouse"], artwork: { file: "aws-redshift", mode: "original" } },
  { id: "aws-rds", name: "Amazon RDS", category: "database", aliases: ["relational database service", "managed database"], artwork: { file: "aws-rds", mode: "original" } },
  { id: "aws-aurora", name: "Amazon Aurora", category: "database", aliases: ["aurora serverless", "relational database"], artwork: { file: "aws-aurora", mode: "original" } },
  { id: "aws-eventbridge", name: "Amazon EventBridge", category: "messaging", aliases: ["event bus", "event routing", "event bridge"], artwork: { file: "aws-eventbridge", mode: "original" } },
  { id: "aws-sqs", name: "Amazon SQS", category: "messaging", aliases: ["simple queue service", "message queue"], artwork: { file: "aws-sqs", mode: "original" } },
  { id: "aws-sns", name: "Amazon SNS", category: "messaging", aliases: ["simple notification service", "pubsub", "fan-out"], artwork: { file: "aws-sns", mode: "original" } },
  { id: "aws-step-functions", name: "AWS Step Functions", category: "infrastructure", aliases: ["workflow", "state machine", "orchestration"], artwork: { file: "aws-step-functions", mode: "original" } },
  { id: "aws-lambda", name: "AWS Lambda", category: "infrastructure", aliases: ["serverless", "function", "faas"], artwork: { file: "aws-lambda", mode: "original" } },
  { id: "aws-ec2", name: "Amazon EC2", category: "infrastructure", aliases: ["compute", "instance", "virtual machine"], artwork: { file: "aws-ec2", mode: "original" } },
  { id: "aws-cloudwatch", name: "Amazon CloudWatch", category: "infrastructure", aliases: ["logging", "metrics", "monitoring"], artwork: { file: "aws-cloudwatch", mode: "original" } },
  { id: "aws-elb", name: "AWS Elastic Load Balancing", category: "infrastructure", aliases: ["elb", "alb", "nlb", "load balancer"], artwork: { file: "aws-elb", mode: "original" } },
  { id: "agones", name: "Agones", category: "infrastructure", aliases: ["kubernetes","game servers","multiplayer"], artwork: { file: "agones", mode: "original" } },
  { id: "opentelemetry", name: "OpenTelemetry", category: "infrastructure", aliases: ["otel","collector","metrics"], artwork: { file: "opentelemetry", mode: "original" } },

  // Cloud providers
  { id: "aws", name: "AWS", aliases: ["amazon", "amazon web services", "ec2"], category: "cloud", artwork: { file: "aws", mode: "stroke" } },
  { id: "azure", name: "Microsoft Azure", aliases: ["microsoft", "azure"], category: "cloud", artwork: { file: "azure", mode: "stroke" } },
  { id: "gcp", name: "Google Cloud", aliases: ["google", "gcp", "gce"], category: "cloud", artwork: { file: "googlecloud", brandColor: "#4285F4" } },

  // Databases & storage
  { id: "postgresql", name: "PostgreSQL", description: "Relational database", capabilities: ["sql", "transactions"], aliases: ["postgres", "psql", "sql"], category: "database", artwork: { file: "postgresql", brandColor: "#4169E1" } },
  { id: "mysql", name: "MySQL", aliases: ["sql"], category: "database", artwork: { file: "mysql", brandColor: "#4479A1" } },
  { id: "mongodb", name: "MongoDB", aliases: ["mongo", "nosql"], category: "database", artwork: { file: "mongodb", brandColor: "#47A248" } },
  { id: "redis", name: "Redis", aliases: ["cache", "kv"], category: "database", artwork: { file: "redis", brandColor: "#FF4438" } },
  { id: "elasticsearch", name: "Elasticsearch", aliases: ["elastic", "search"], category: "database", artwork: { file: "elasticsearch", brandColor: "#005571" } },
  { id: "cassandra", name: "Cassandra", aliases: ["apache cassandra", "nosql"], category: "database", artwork: { file: "apachecassandra", brandColor: "#1287B1" } },
  { id: "sqlite", name: "SQLite", aliases: ["sqlite", "embedded db"], category: "database", artwork: { file: "sqlite", brandColor: "#003B57" } },
  { id: "s3", technologyId: "aws-s3", name: "S3", aliases: ["amazon s3", "object storage", "bucket"], category: "database", artwork: { file: "s3", mode: "stroke" } },
  { id: "dynamodb", technologyId: "aws-dynamodb", name: "DynamoDB", aliases: ["amazon dynamodb", "dynamo", "nosql"], category: "database", artwork: { file: "dynamodb", mode: "stroke" } },

  // Infrastructure
  { id: "docker", name: "Docker", aliases: ["container"], category: "infrastructure", artwork: { file: "docker", brandColor: "#2496ED" } },
  { id: "kubernetes", name: "Kubernetes", aliases: ["k8s", "kubes", "cluster", "orchestration"], category: "infrastructure", artwork: { file: "kubernetes", brandColor: "#326CE5" } },
  { id: "nginx", name: "NGINX", aliases: ["reverse proxy", "web server"], category: "infrastructure", artwork: { file: "nginx", brandColor: "#009639" } },
  { id: "envoy", name: "Envoy", aliases: ["proxy", "service mesh", "sidecar"], category: "infrastructure", artwork: { file: "envoyproxy", brandColor: "#AC6199" } },
  { id: "prometheus", name: "Prometheus", aliases: ["metrics", "monitoring"], category: "infrastructure", artwork: { file: "prometheus", brandColor: "#E6522C" } },
  { id: "grafana", name: "Grafana", aliases: ["dashboards", "monitoring"], category: "infrastructure", artwork: { file: "grafana", brandColor: "#F46800" } },
  { id: "terraform", name: "Terraform", aliases: ["iac", "provisioning"], category: "infrastructure", artwork: { file: "terraform", brandColor: "#7B42BC" } },
  { id: "cloudflare", name: "Cloudflare", aliases: ["cdn", "dns", "edge"], category: "infrastructure", artwork: { file: "cloudflare", brandColor: "#F6821F" } },
  { id: "load-balancer", name: "Load balancer", aliases: ["lb", "elb", "alb", "haproxy", "balance"], category: "infrastructure", artwork: { file: "load-balancer", mode: "stroke" } },
  { id: "api-gateway", name: "API gateway", aliases: ["gateway", "api gw", "ingress"], category: "infrastructure", artwork: { file: "api-gateway", mode: "stroke" } },
  { id: "firewall", name: "Firewall", aliases: ["waf", "security group", "filter"], category: "infrastructure", artwork: { file: "firewall", mode: "stroke" } },
  { id: "dns", name: "DNS", aliases: ["domain", "route53", "nameserver"], category: "infrastructure", artwork: { file: "dns", mode: "stroke" } },
  { id: "cdn", name: "CDN", aliases: ["content delivery", "edge cache", "static assets"], category: "infrastructure", artwork: { file: "cdn", mode: "stroke" } },

  // Messaging
  { id: "kafka", name: "Kafka", aliases: ["apache kafka", "streaming", "event log"], category: "messaging", artwork: { file: "apachekafka", brandColor: "#231F20" } },
  { id: "rabbitmq", name: "RabbitMQ", aliases: ["rabbit", "amqp", "queue"], category: "messaging", artwork: { file: "rabbitmq", brandColor: "#FF6600" } },
  { id: "pubsub", name: "Pub/Sub", aliases: ["google pubsub", "google cloud pub/sub", "topic"], category: "messaging", artwork: { file: "googlepubsub", brandColor: "#4285F4" } },
  { id: "sqs", technologyId: "aws-sqs", name: "SQS", aliases: ["amazon sqs", "queue", "simple queue"], category: "messaging", artwork: { file: "sqs", mode: "stroke" } },
  { id: "sns", technologyId: "aws-sns", name: "SNS", aliases: ["amazon sns", "notification", "fan-out", "fanout"], category: "messaging", artwork: { file: "sns", mode: "stroke" } },
  { id: "event-bus", name: "Event bus", aliases: ["eventbridge", "bus", "events"], category: "messaging", artwork: { file: "event-bus", mode: "stroke" } },

  // Languages & frameworks
  { id: "nodejs", name: "Node.js", aliases: ["node", "javascript runtime"], category: "language", artwork: { file: "nodedotjs", brandColor: "#5FA04E" } },
  { id: "react", name: "React", aliases: ["reactjs", "frontend", "ui library"], category: "language", artwork: { file: "react", brandColor: "#61DAFB" } },
  { id: "nextjs", name: "Next.js", aliases: ["next", "react framework"], category: "language", artwork: { file: "nextdotjs", brandColor: "#000000" } },
  { id: "python", name: "Python", aliases: ["py", "django", "flask", "fastapi"], category: "language", artwork: { file: "python", brandColor: "#3776AB" } },
  { id: "java", name: "Java", aliases: ["jvm", "openjdk", "spring boot"], category: "language", artwork: { file: "openjdk" } },
  { id: "go", name: "Go", aliases: ["golang"], category: "language", artwork: { file: "go", brandColor: "#00ADD8" } },
  { id: "spring", name: "Spring Boot", aliases: ["spring", "springboot", "java framework"], category: "language", artwork: { file: "springboot", brandColor: "#6DB33F" } },
  { id: "express", name: "Express", aliases: ["expressjs", "node framework", "api"], category: "language", artwork: { file: "express", brandColor: "#000000" } },

  // AI infrastructure
  { id: "llm", name: "LLM", aliases: ["large language model", "gpt", "model", "foundation model"], category: "ai", artwork: { file: "llm", mode: "stroke" } },
  { id: "embedding", name: "Embedding model", aliases: ["embeddings", "vectors", "encoder"], category: "ai", artwork: { file: "embedding", mode: "stroke" } },
  { id: "vector-db", name: "Vector database", aliases: ["vectordb", "pinecone", "weaviate", "qdrant", "similarity search"], category: "ai", artwork: { file: "vector-db", mode: "stroke" } },
  { id: "ai-agent", name: "AI agent", aliases: ["agent", "assistant", "copilot"], category: "ai", artwork: { file: "ai-agent", mode: "stroke" } },
  { id: "mcp-server", name: "MCP server", aliases: ["mcp", "model context protocol", "tool server"], category: "ai", artwork: { file: "mcp-server", mode: "stroke" } },
  { id: "retrieval", name: "Retrieval pipeline", aliases: ["rag", "retrieval augmented generation", "rerank", "chunking"], category: "ai", artwork: { file: "retrieval", mode: "stroke" } },

  // Generic architectural components
  { id: "database", name: "Database", category: "generic", aliases: ["db", "cylinder", "datastore"], artwork: { file: "database", mode: "stroke" } },
  { id: "cache", name: "Cache", category: "generic", aliases: ["in-memory", "key value"], artwork: { file: "cache", mode: "stroke" } },
  { id: "message-queue", name: "Message queue", category: "generic", aliases: ["broker", "buffer", "fifo"], artwork: { file: "message-queue", mode: "stroke" } },
  { id: "object-storage", name: "Object storage", category: "generic", aliases: ["bucket", "blob storage"], artwork: { file: "object-storage", mode: "stroke" } },
  { id: "server", name: "Server", category: "generic", aliases: ["host", "compute", "vm", "machine"], artwork: { file: "server", mode: "stroke" } },
  { id: "client", name: "Client", aliases: ["desktop", "laptop", "device", "workstation"], category: "generic", artwork: { file: "client", mode: "stroke" } },
  { id: "browser", name: "Browser", aliases: ["web", "frontend", "spa"], category: "generic", artwork: { file: "browser", mode: "stroke" } },
  { id: "mobile", name: "Mobile app", aliases: ["phone", "ios", "android", "app"], category: "generic", artwork: { file: "mobile", mode: "stroke" } },
  { id: "microservice", name: "Microservice", aliases: ["service", "api service", "backend"], category: "generic", artwork: { file: "microservice", mode: "stroke" } },
  { id: "worker", name: "Worker", aliases: ["job", "cron", "background task", "consumer"], category: "generic", artwork: { file: "worker", mode: "stroke" } },
  { id: "external", name: "External service", aliases: ["third party", "3rd party", "saas", "partner", "vendor"], category: "generic", artwork: { file: "external", mode: "stroke" } },
  { id: "deploy-box", name: "Deployment unit", aliases: ["container", "pod", "deployment", "host", "vm", "server"], category: "generic", artwork: { file: "deploy-box", mode: "stroke" } },
];


export function createComponentCatalog(definitions: readonly ComponentDefinition[]) {
  const entries = new Map<string, ComponentDefinition>();
  for (const definition of definitions) {
    if (!/^[a-z0-9-]+$/.test(definition.id) || entries.has(definition.id)) {
      throw new Error("Invalid or duplicate component ID: " + definition.id);
    }
    entries.set(definition.id, definition);
  }
  for (const definition of entries.values()) {
    const canonical = definition.technologyId;
    if (canonical && (canonical === definition.id || !entries.has(canonical) || entries.get(canonical)?.technologyId)) {
      throw new Error("Invalid canonical technology for component: " + definition.id);
    }
  }
  return {
    get: (id: string) => entries.get(id),
    search(query: string) {
      const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
      if (tokens.length === 0) return [...entries.values()];
      return [...entries.values()]
        .map(definition => {
          const { id, name, category, aliases = [], description = "", capabilities = [] } = definition;
          const hay = [id, name, category, ...aliases, description, ...capabilities].join(" ").toLowerCase();
          const score = tokens.reduce((total, token) =>
            total + 2 * Number(name.toLowerCase().includes(token)) + Number(id.includes(token)), 0);
          return { definition, hay, score };
        })
        .filter(({ hay }) => tokens.every(token => hay.includes(token)))
        .sort((a, b) => b.score - a.score || a.definition.name.localeCompare(b.definition.name, "en"))
        .map(({ definition }) => definition);
    },
  };
}
export type ComponentCatalog = ReturnType<typeof createComponentCatalog>;
export const componentCatalog = createComponentCatalog(componentDefinitions);
