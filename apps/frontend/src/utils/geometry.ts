import { ArrowElement, DrawElement, Point } from "../types";
import { resolveAnchor } from "./anchors";

export const getRotatedCorners = (element: DrawElement): Point[] => {
    const { x, y, width, height, angle = 0 } = element;
    const centerX = x + width / 2;
    const centerY = y + height / 2;

    const corners = [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height }
    ];

    return corners.map(p => {
        const translatedX = p.x - centerX;
        const translatedY = p.y - centerY;
        const rotatedX = translatedX * Math.cos(angle) - translatedY * Math.sin(angle);
        const rotatedY = translatedX * Math.sin(angle) + translatedY * Math.cos(angle);
        return {
            x: rotatedX + centerX,
            y: rotatedY + centerY
        };
    });
};

export const isPointInRect = (point: Point, x: number, y: number, width: number, height: number): boolean => {
    return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
};

export const getConnectedArrowEndPoints =
    (
        elements: DrawElement[],
        arrow: ArrowElement,
        startElementId?: string,
        endElementId?: string,

    ) => {

        let startPoint = arrow.startPoint;
        let endPoint = arrow.endPoint;

        if (startElementId) {
            const startElement = elements.find(el => el.id === startElementId);
            if (startElement) {
                startPoint = resolveAnchor(startElement, {
                    side: arrow.startSide,
                    toward: arrow.endPoint,
                });
            }
        }

        if (endElementId) {
            const endElement = elements.find(el => el.id === endElementId);
            if (endElement) {
                endPoint = resolveAnchor(endElement, {
                    side: arrow.endSide,
                    toward: arrow.startPoint,
                });
            }
        }

        return { startPoint, endPoint };

    };

export const getElementSide = (
    element : DrawElement,
    point : Point
)=>{
    const { x, y, width, height } = element;
    if (point.x < x) return 'left';
    if (point.x > x + width) return 'right';
    if (point.y < y) return 'top';
    if (point.y > y + height) return 'bottom';
    return 'inside';
};