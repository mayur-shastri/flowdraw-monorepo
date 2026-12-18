# Icon library — sources & licensing

The component library ships 52 technology glyphs. They fall into two groups
with different provenance. The registry (`src/icons/techIcons.ts`) records
the source of every icon; the `mode` field distinguishes them.

## Brand icons — Simple Icons (CC0 1.0 Universal)

27 brand marks are vendored from **Simple Icons v15.22.0** under
`src/assets/tech-icons/*.svg`:

> Simple Icons dedicates its icon collection to the public domain under
> [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).
> Fetched once via `npm pack simple-icons@15`; the package is NOT a runtime
> dependency — the SVGs are vendored so the app renders offline.

Covered brands: Google Cloud, PostgreSQL, MySQL, MongoDB, Redis,
Elasticsearch, Cassandra, SQLite, Docker, Kubernetes, NGINX, Envoy,
Prometheus, Grafana, Terraform, Cloudflare, Kafka, RabbitMQ, Google Pub/Sub,
Node.js, React, Next.js, Python, OpenJDK (Java), Go, Spring Boot, Express.

`mode: "fill"` — single-path glyphs tinted with the element's stroke color
(the brand hex is applied as the default stroke at creation; users can
recolor). Brand colors are suggestive defaults, not trademark claims.

## Not covered by Simple Icons — original artwork

AWS, Azure, S3, DynamoDB, SQS, SNS, and HAProxy have no Simple Icons entry
(the project does not ship those marks), and generic/AI glyphs exist nowhere
as brands. These 25 glyphs are **original FlowDraw line icons** (24×24 grid,
2px round stroke, `currentColor`), drawn for this project and licensed with
the app:

`aws, azure, s3, dynamodb, sqs, sns, load-balancer, api-gateway, firewall,
dns, cdn, event-bus, llm, embedding, vector-db, ai-agent, mcp-server,
retrieval, client, browser, mobile, microservice, worker, external,
deploy-box`.

They are deliberately abstract (no copied logos). AWS/Azure are distinguished
by the registry name, default label, and aliases — the glyph is a neutral
cloud/pane mark.

## Stable identity

`TechIconDef.id` is the serializable identity stored on
`IconElement.icon`. It must never be renamed or reused for another
technology; renaming breaks saved diagrams. To add an icon:

1. Drop the 24×24 SVG into `src/assets/tech-icons/<id>.svg`
   (fill-based brand → `mode: "fill"`; stroked original → `mode: "stroke"`
   with `stroke="currentColor"` and no duplicate stroke attributes).
2. Add a `DefInput` entry with `id`, `name`, `aliases`, `category`.
3. Extend the coverage test in `techIcons.test.ts`.

## Rendering notes

- Canvas: glyphs decode from tinted data URLs through a shared
  `HTMLImageElement` cache (`iconImageCache.ts`), aspect-fit into the
  element's glyph box, with a dashed placeholder while decoding. Colors come
  from the element stroke, so icons stay legible on light and dark
  backgrounds.
- SVG export inlines the raw (tinted) SVG markup — full fidelity, no raster.
- Unknown `icon` ids render a dashed placeholder; old diagrams never break.
