import { Component, lazy, Suspense, type ReactNode } from "react";
import Studio from "./studio/Studio";
const Classic = lazy(() => import("./AppClassic"));
class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p>
        Practice interrupted. <a href="/">Restart</a> or{" "}
        <a href="?classic">try classic lessons</a>.
      </p>
    ) : (
      this.props.children
    );
  }
}
export default function App() {
  return (
    <Boundary>
      <Suspense fallback="Loading lessons…">
        {new URLSearchParams(location.search).has("classic") ? (
          <Classic />
        ) : (
          <Studio />
        )}
      </Suspense>
    </Boundary>
  );
}
