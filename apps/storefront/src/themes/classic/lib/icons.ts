// Port of lucide_icon_nodes(): inner SVG nodes of the bundled lucide icons.

const icons = import.meta.glob<string>("../legacy/icons/lucide/*.svg", { eager: true, query: "?raw", import: "default" });

export function iconNodes(name: string): string {
    const nodes = icons[`../legacy/icons/lucide/${name}.svg`];

    if (nodes === undefined) {
        throw new Error(`Unknown icon [${name}].`);
    }

    return nodes.trim();
}
