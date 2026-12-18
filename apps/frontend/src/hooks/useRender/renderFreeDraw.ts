import { FreedrawElement } from "../../types";

type StrokeContext = Pick<CanvasRenderingContext2D, "beginPath" | "moveTo" | "lineTo" | "stroke">;

export const renderFreedraw = (ctx: StrokeContext, element: FreedrawElement) => {
    const { points } = element;

    if (!Array.isArray(points) || points.length < 2) return;

    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);

    for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
    }

    ctx.stroke();
};
