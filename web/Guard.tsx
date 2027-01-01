import { Component, type ReactNode } from "react";
import { cx, error, page, primary } from "./ui.ts";

/** Says what went wrong instead of leaving a blank page. The other pages still work. */
export class Guard extends Component<{ children: ReactNode; onDrop?: () => void }, { problem: Error | null }> {
  override state = { problem: null as Error | null };
  static getDerivedStateFromError = (problem: Error) => ({ problem });

  override render() {
    const { problem } = this.state;
    const { children, onDrop } = this.props;
    if (!problem) return children;
    return (
      <main className={cx(page, "grid max-w-184 gap-4")}>
        <h1>Something went wrong</h1>
        <p className={error} role="alert">{problem.message}</p>
        <div className="flex gap-2"><button className={primary} onClick={() => location.reload()}>Try again</button>
          {onDrop && <button onClick={() => { if (confirm("Drop your changes?")) { onDrop(); this.setState({ problem: null }); } }}>Drop your changes</button>}</div>
      </main>
    );
  }
}
