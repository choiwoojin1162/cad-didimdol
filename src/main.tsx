import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import './style.css'

class Guard extends Component<{ children: ReactNode }, { err: string }> {
  state = { err: '' }
  static getDerivedStateFromError(e: unknown) { return { err: String(e) } }
  render() {
    return this.state.err ? <div className="boot"><b>화면에 문제가 생겼습니다</b><span>작업은 저장되어 있습니다. 다시 불러오면 이어서 할 수 있습니다.</span><small>{this.state.err}</small>
      <button className="primary" onClick={() => location.reload()}>다시 불러오기</button></div> : this.props.children
  }
}
createRoot(document.getElementById('root')!).render(<Guard><App /></Guard>)
