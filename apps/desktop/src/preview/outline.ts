import { buildOutlineTree, type OutlineNode } from "@/core/outline-tree";

type Heading = { title: string; level: number; id: string };

export function renderOutline(
  host: HTMLElement,
  items: Heading[],
  jump: (id: string) => void,
) {
  function branch(nodes: OutlineNode<Heading>[]) {
    const list = document.createElement("ul");
    for (const { item, children } of nodes) {
      const row = document.createElement("li");
      const link = document.createElement("button");
      link.textContent = link.title = item.title;
      link.onclick = () => {
        host.querySelector("[aria-current]")?.removeAttribute("aria-current");
        link.setAttribute("aria-current", "true");
        jump(item.id);
      };
      row.append(link);
      if (children.length) {
        const toggle = document.createElement("button");
        const group = branch(children);
        toggle.setAttribute("aria-label", "展开或折叠 " + item.title);
        toggle.setAttribute("aria-expanded", "true");
        toggle.onclick = () => {
          group.hidden = !group.hidden;
          toggle.setAttribute("aria-expanded", String(!group.hidden));
        };
        row.prepend(toggle);
        row.append(group);
      }
      list.append(row);
    }
    return list;
  }
  host.append(branch(buildOutlineTree(items)));
}
