import { ArrowElement, DrawElement, Point, Connection } from "../../types";
import { resolveAnchor } from "../../utils/anchors";
import { collapseCollinear, createStableRouter, routeThroughWaypoints } from "../../utils/orthogonalRouter";
import { dashPattern } from "./dashPattern";

// One hysteresis cache for all connectors: plain points only, so it can
// never leak into undo, persistence, or collaboration.
const stableRouter = createStableRouter();

export const renderArrow = (
    ctx: CanvasRenderingContext2D,
    element: ArrowElement,
    connections: Connection[],
    elements: DrawElement[],
) => {
    const { style, endSide, startSide, startArrow, lineStyle, routing, text } = element;
    const strokeWidth = style.strokeWidth || 2;
    const color = style.strokeColor || "#000000";
    const arrowSize = Math.max(8, strokeWidth * 2);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = strokeWidth;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.setLineDash(dashPattern(lineStyle, strokeWidth));

    // Pinned user waypoints splice into the stable orthogonal route (or form a
    // direct polyline in straight mode); curved mode smooths the chord
    // polyline. Absent routing means orthogonal.
    const fullPath = computeArrowPath(element, connections, elements);
    const startOutside = fullPath[0];
    const endOutside = fullPath[fullPath.length - 1];

    if (routing === "curved") {
        drawSmoothPath(ctx, fullPath);
    } else {
        const controlPoints = fullPath.slice(1, -1);
        ctx.beginPath();
        ctx.moveTo(startOutside.x, startOutside.y);
        for (const pt of controlPoints) {
            ctx.lineTo(pt.x, pt.y);
        }
        ctx.lineTo(endOutside.x, endOutside.y);
    }

    ctx.stroke();

    // --- Arrowheads ---
    ctx.setLineDash([]);
    let arrowAngle: number;

    if (endSide) {
        switch (endSide) {
            case 'top': arrowAngle = Math.PI / 2; break;
            case 'bottom': arrowAngle = -Math.PI / 2; break;
            case 'left': arrowAngle = 0; break;
            case 'right': arrowAngle = Math.PI; break;
            default: arrowAngle = 0;
        }
    } else {
        const beforeEnd = fullPath.length > 1 ? fullPath[fullPath.length - 2] : startOutside;
        arrowAngle = Math.atan2(endOutside.y - beforeEnd.y, endOutside.x - beforeEnd.x);
    }

    drawModernArrowhead(ctx, endOutside, arrowAngle, arrowSize);

    if (startArrow) {
        let startAngle: number;
        if (startSide) {
            switch (startSide) {
                case 'top': startAngle = -Math.PI / 2; break;
                case 'bottom': startAngle = Math.PI / 2; break;
                case 'left': startAngle = Math.PI; break;
                case 'right': startAngle = 0; break;
                default: startAngle = 0;
            }
        } else {
            const afterStart = fullPath.length > 1 ? fullPath[1] : endOutside;
            startAngle = Math.atan2(startOutside.y - afterStart.y, startOutside.x - afterStart.x);
        }
        drawModernArrowhead(ctx, startOutside, startAngle, arrowSize);
    }

    // --- Connector label, centered on the path with a halo pill ---
    const label = (text ?? "").trim();
    if (label) {
        const mid = pathMidpoint(fullPath);
        const fontSize = style.fontSize || 14;
        ctx.save();
        ctx.font = `${fontSize}px ${style.fontFamily || "Arial"}`;
        const metrics = ctx.measureText(label);
        const padX = 6;
        const pillW = metrics.width + padX * 2;
        const pillH = fontSize + 8;
        ctx.fillStyle = style.backgroundColor && style.backgroundColor !== "transparent"
            ? style.backgroundColor
            : "#ffffff";
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.rect(mid.x - pillW / 2, mid.y - pillH / 2, pillW, pillH);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, mid.x, mid.y + 1, pillW - 4);
        ctx.restore();
    }

    ctx.restore();

};

/** Smooth curve through path nodes via midpoint quadratics. */
function drawSmoothPath(ctx: CanvasRenderingContext2D, points: Point[]): void {
    if (points.length < 2) return;
    if (points.length === 2) {
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        ctx.lineTo(points[1].x, points[1].y);
        return;
    }
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++) {
        const midX = (points[i].x + points[i + 1].x) / 2;
        const midY = (points[i].y + points[i + 1].y) / 2;
        ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
}

/** Arc-length midpoint of a polyline (label anchor). */
export function pathMidpoint(points: Point[]): Point {
    if (points.length === 0) return { x: 0, y: 0 };
    if (points.length === 1) return { ...points[0] };
    let total = 0;
    const segLens: number[] = [];
    for (let i = 0; i + 1 < points.length; i++) {
        const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
        segLens.push(len);
        total += len;
    }
    if (total === 0) return { ...points[0] };
    let target = total / 2;
    for (let i = 0; i + 1 < points.length; i++) {
        if (target <= segLens[i]) {
            const t = segLens[i] === 0 ? 0 : target / segLens[i];
            return {
                x: points[i].x + (points[i + 1].x - points[i].x) * t,
                y: points[i].y + (points[i + 1].y - points[i].y) * t,
            };
        }
        target -= segLens[i];
    }
    return { ...points[points.length - 1] };
}

/** Full rendered path (start → intermediates → end) for an arrow, using the same
 *  stable router the renderer uses. Shared with editing (waypoint insertion). */
export function computeArrowPath(
    element: ArrowElement,
    connections: Connection[],
    elements: DrawElement[],
): Point[] {
    const { startPoint, endPoint, startSide, endSide, connectionId, waypoints, routing } = element;

    const conn = connections.find(c => c.id === connectionId);
    const startElement = elements.find(el => el.id === conn?.startElementId);
    const endElement = elements.find(el => el.id === conn?.endElementId);

    const startOutside = getPointOutsideElement(startElement, startPoint, endPoint, startSide ?? undefined);
    const endOutside = getPointOutsideElement(endElement, endPoint, startPoint, endSide ?? undefined);

    // Curved routing smooths the chord polyline (ends + pinned waypoints);
    // obstacle avoidance stays an orthogonal-mode feature.
    if (routing === "curved") {
        return collapseCollinear([startOutside, ...(waypoints ?? []), endOutside]);
    }

    const obstacles = elements
      .filter(
        (el) =>
          !el.isDeleted &&
          el.id !== conn?.startElementId &&
          el.id !== conn?.endElementId &&
          el.type !== "arrow" &&
          el.type !== "line"
      )
      .map((el) => ({ x: el.x, y: el.y, width: el.width, height: el.height }));
    const controlPoints = routeThroughWaypoints(
      {
        start: startOutside,
        end: endOutside,
        startSide: startSide ?? null,
        endSide: endSide ?? null,
        obstacles,
        waypoints,
        straight: routing === "straight",
      },
      (req) =>
        stableRouter({
          key: element.id,
          ...req,
        })
    );

    return [startOutside, ...controlPoints, endOutside];
}

function getPointOutsideElement(
    element: DrawElement | undefined,
    fromPoint: Point,
    toPoint: Point,
    forceSide?: 'top' | 'bottom' | 'left' | 'right'
): Point {
    if (!element) return fromPoint;
    const padding = 6;

    // Single anchor resolver: real per-type geometry. The clearance offset
    // keeps the historical axis-aligned behavior for stored sides.
    const base = resolveAnchor(element, {
        side: forceSide ?? undefined,
        toward: toPoint,
    });

    switch (forceSide) {
        case 'top':
            return { x: base.x, y: base.y - padding };
        case 'bottom':
            return { x: base.x, y: base.y + padding };
        case 'left':
            return { x: base.x - padding, y: base.y };
        case 'right':
            return { x: base.x + padding, y: base.y };
        default: {
            // No stored side: push out from the resolved boundary point
            // along the exit direction.
            const cx = element.x + element.width / 2;
            const cy = element.y + element.height / 2;
            const dx = base.x - cx;
            const dy = base.y - cy;
            const m = Math.hypot(dx, dy) || 1;
            return { x: base.x + (dx / m) * padding, y: base.y + (dy / m) * padding };
        }
    }
}

function drawModernArrowhead(
    ctx: CanvasRenderingContext2D,
    point: Point,
    angle: number,
    size: number
) {
    ctx.save();
    ctx.translate(point.x, point.y);
    ctx.rotate(angle);

    ctx.beginPath();
    // Sleeker arrowhead: longer and narrower
    ctx.moveTo(0, 0);
    ctx.lineTo(-size * 1.2, -size * 0.45);
    ctx.lineTo(-size * 0.7, 0);
    ctx.lineTo(-size * 1.2, size * 0.45);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
}