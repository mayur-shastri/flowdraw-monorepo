# Multiplayer infrastructure example

The landing page uses the existing FlowDraw SVG exporter and the editable diagram in `src/fixtures/multiplayer.json`. Download the JSON from the preview and open it with the editor's diagram import action. The example uses native technology components, frame membership, text and editable connector waypoints. The preview remains a static SVG, so landing-page visitors do not initialize an editor or fetch artwork from a CDN.

The connector bends are pinned orthogonal paths in straight routing mode. This keeps them in the intended lanes through overlapping frame boundaries while preserving editable endpoints. Move the pinned waypoints as needed after rearranging nodes. A solid line represents gameplay or a synchronous request. Dashed connectors represent operations such as allocation, event delivery, or metrics collection. Dashed frame outlines identify boundaries.

Regenerate the SVG after editing the fixture or its icon artwork:

```sh
node apps/frontend/scripts/export-multiplayer.mjs
```

## Session routing

- CloudFront serves assets from an S3 origin. Route 53 handles DNS, and players authenticate with Cognito. API Gateway verifies the JWT for HTTPS matchmaking requests. The matchmaker holds tickets in Redis and requests allocation in the selected region.
- Agones allocates a dedicated authoritative game server. The allocator resolves that server's EC2 node private IP and assigned UDP host port to the custom-routing accelerator's public listener port. It returns the public endpoint and a match admission ticket. The server checks the ticket. FleetAutoscaler maintains spare ready game servers. The example draws one fleet repeated in the three named regions.
- Global Accelerator forwards UDP to that exact EC2 IP and host port using its static custom-routing map. This requires registered VPC subnet endpoints, UDP destination ranges that cover the Agones host ports, and an allowed destination. An ordinary round-robin listener would not provide this guarantee. [AWS custom routing](https://docs.aws.amazon.com/global-accelerator/latest/dg/about-custom-routing-how-it-works.html)
- Kafka decouples match events from inventory, rankings and analytics. Inventory writes player progression to PostgreSQL, the leaderboard projects scores into DynamoDB, and analytics loads Redshift in batches. OpenTelemetry collects metrics, Prometheus scrapes the metrics exporter, and Grafana queries Prometheus.
