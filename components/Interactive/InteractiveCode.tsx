import React from "react";
import dynamic from "next/dynamic";
import type { ComponentProps } from "react";
import { useNotionContext } from "../../packages/notionx/context";
import { Code as StandardCode } from "../../utils/notion-components";
import { getInteractiveSource, parseInteractiveBlock } from "./parser";
import { Frame } from "./sdk";
import { describeInteractive } from "./static-representation";

const Loading = () => <p className="viz-status" role="status">시각화를 불러오는 중이에요.</p>;
const ChartView = dynamic(() => import("./ChartView"), { ssr: false, loading: Loading });
const Structures = dynamic(() => import("./Structures"), { loading: Loading });
const Registered = dynamic(() => import("./registry"), { loading: Loading });
const Sandbox = dynamic(() => import("./sandbox/Sandbox"), { ssr: false, loading: Loading });

function ErrorMessage() {
  return <Frame><p className="viz-status" role="status">인터랙티브 콘텐츠를 표시할 수 없어요.</p></Frame>;
}

class BlockBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <ErrorMessage /> : this.props.children; }
}

export function InteractiveCode({ block, staticPreview = false }: ComponentProps<typeof StandardCode> & { staticPreview?: boolean }) {
  const { darkMode } = useNotionContext();
  const spec = parseInteractiveBlock(block);
  const [hydrated, setHydrated] = React.useState(false);
  const showPreview = staticPreview && (spec?.kind === "chart" || spec?.kind === "react");
  React.useEffect(() => {
    if (showPreview) setHydrated(true);
  }, [showPreview]);
  if (!spec) return <StandardCode block={block} />;
  if (showPreview && !hydrated) {
    const { title, table } = describeInteractive(spec);
    return <div className="blog-viz" data-viz-kind={spec.kind}>
      <Frame title={title}>
        {table ? <div className="overflow-x-auto">
          <table>
            <caption>{`차트 데이터 (${table.rows.length}/${table.total}행)`}</caption>
            <thead><tr>{table.fields.map((field) => <th key={field} scope="col">{field}</th>)}</tr></thead>
            <tbody>{table.rows.map((row, rowIndex) => <tr key={rowIndex}>
              {row.map((cell, index) => <td key={table.fields[index]}>{cell}</td>)}
            </tr>)}</tbody>
          </table>
        </div> : <p className="viz-status">JavaScript를 켜면 인터랙티브 콘텐츠를 볼 수 있어요.</p>}
      </Frame>
    </div>;
  }
  let content: React.ReactNode;
  switch (spec.kind) {
    case "invalid": content = <ErrorMessage />; break;
    case "react": content = <Sandbox source={spec.source} darkMode={darkMode} />; break;
    case "chart": {
      const chart = <ChartView spec={spec.spec} darkMode={darkMode} />;
      content = spec.title || !spec.spec.card ? <Frame title={spec.title}>{chart}</Frame> : chart;
      break;
    }
    case "component": content = <Registered name={spec.name} title={spec.title} />; break;
    default: content = <Structures spec={spec} />;
  }
  return <div className="blog-viz" data-viz-kind={spec.kind}>
    <BlockBoundary key={getInteractiveSource(block).source}>{content}</BlockBoundary>
  </div>;
}
