import { useCanvasContext } from "../../contexts/CanvasContext/CanvasContext";
import { ArrowElement, DrawElement, FrameElement, FreedrawElement, IconElement, LineElement, SelectionOutline, TextElement } from "../../types";
import { renderArrow } from "./renderArrow";
import { renderDiamond } from "./renderDiamond";
import { renderEllipse } from "./renderEllipse";
import { renderFrame } from "./renderFrame";
import { renderFreedraw } from "./renderFreeDraw";
import { renderIcon } from "./renderIcon";
import { renderLine } from "./renderLine";
import { renderRectangle } from "./renderRectangle";
import { renderRhombus } from "./renderRhombus";
import { drawSelectionOutline } from "./renderSelectionOutline";
import { renderCenteredText, renderText } from "./renderText";

export const useRender = () => {

    const { elements, connections, selectedElementIds } = useCanvasContext();

    const renderElement = (
        ctx: CanvasRenderingContext2D,
        element: DrawElement | SelectionOutline,
        multiSelectionFlag: boolean) => {
        // If element is marked for lazy deletion, dont render it
        if(element.isDeleted) return;
        if (element.type === "selection-outline") {
            drawSelectionOutline(ctx, { ...element, type: "rectangle" }, multiSelectionFlag, connections, elements);
            return;
        }
        const { style } = element;
        const isSelected = selectedElementIds.includes(element.id);

        ctx.strokeStyle = style.strokeColor;
        ctx.fillStyle = style.backgroundColor;
        ctx.lineWidth = style.strokeWidth;
        ctx.globalAlpha = style.opacity;

        ctx.save();

        if (element.angle !== 0) {
            const centerX = element.x + element.width / 2;
            const centerY = element.y + element.height / 2;

            ctx.translate(centerX, centerY);
            ctx.rotate(element.angle);
            ctx.translate(-centerX, -centerY);
        }

        switch (element.type) {
            case 'freedraw':
                renderFreedraw(ctx, element as FreedrawElement);
                break;
            case 'rectangle':
                renderRectangle(ctx, element);
                break;
            case 'ellipse':
                renderEllipse(ctx, element);
                break;
            case 'arrow': {
                renderArrow(ctx, element as ArrowElement, connections, elements);
                break;
            }
            case 'line':
                renderLine(ctx, element as LineElement);
                break;
            case 'diamond':
                renderDiamond(ctx, element);
                break;
            case 'rhombus':
                renderRhombus(ctx, element);
                break;
            case 'text':
                renderText(ctx, element as TextElement);
                break;
            case 'icon':
                renderIcon(ctx, element as IconElement);
                break;
            case 'opaque':
                ctx.setLineDash([5, 4]);
                ctx.strokeRect(element.x, element.y, Math.max(40, element.width), Math.max(24, element.height));
                break;
            case 'frame':
                renderFrame(ctx, element as FrameElement);
                break;
        }

        // Icons and frames paint their own caption/title; arrows paint their
        // label on the routed path inside renderArrow.
        if (
            element.text &&
            element.text.trim() !== '' &&
            element.type !== 'freedraw' &&
            element.type !== 'line' &&
            element.type !== 'icon' &&
            element.type !== 'frame' &&
            element.type !== 'arrow'
        ) {
            renderCenteredText(ctx, element);
        }

        if (isSelected) {
            drawSelectionOutline(ctx, element, multiSelectionFlag, connections, elements);
        }

        ctx.restore();
    };

    return { renderElement};

};