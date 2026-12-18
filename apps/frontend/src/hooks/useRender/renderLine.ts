import { LineElement } from "../../types";
import { dashPattern } from "./dashPattern";
import { renderCenteredText } from "./renderText";

export const renderLine = (ctx: CanvasRenderingContext2D, element: LineElement) => {
    const { startPoint, endPoint, style, lineStyle } = element;

    ctx.save();
    ctx.setLineDash(dashPattern(lineStyle, style?.strokeWidth ?? 2));
    ctx.beginPath();
    ctx.moveTo(startPoint.x, startPoint.y);
    ctx.lineTo(endPoint.x, endPoint.y);
    ctx.stroke();
    ctx.restore();

    // Draw centered text for line if present
    if (element.text && element.text.trim() !== '') {
        renderCenteredText(ctx, element);
    }
};