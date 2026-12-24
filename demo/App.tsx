import { useEffect } from 'react';
import { VERSION } from 'atomic-tui';
import { AnimationDemo } from './AnimationDemo';
import { AtlasSheet } from './AtlasSheet';
import { EffectsDemo } from './EffectsDemo';
import { FormsDemo } from './FormsDemo';
import { HostDemo } from './HostDemo';
import { HudDemo } from './HudDemo';
import { InputDemo } from './InputDemo';
import { MenusDemo } from './MenusDemo';
import { ReactDemo } from './ReactDemo';
import { RendererDemo } from './RendererDemo';
import { Showcase } from './Showcase';
import { WindowsDemo } from './WindowsDemo';

export function App() {
  useEffect(() => {
    document.title = `atomic-tui demo ${VERSION}`;
  }, []);
  // `?showcase=<name>` shows a scene of the README's screenshots.
  const showcase = new URLSearchParams(window.location.search).get('showcase');
  if (showcase !== null) return <Showcase name={showcase} />;
  // `?animation` shows the animation page.
  if (new URLSearchParams(window.location.search).has('animation')) return <AnimationDemo />;
  // `?effects` shows the shader effects.
  if (new URLSearchParams(window.location.search).has('effects')) return <EffectsDemo />;
  // `?react` shows the React layer.
  if (new URLSearchParams(window.location.search).has('react')) return <ReactDemo />;
  // `?input` shows the mouse and keyboard.
  if (new URLSearchParams(window.location.search).has('input')) return <InputDemo />;
  // `?windows` shows windows, text and the message log.
  if (new URLSearchParams(window.location.search).has('windows')) return <WindowsDemo />;
  // `?menus` shows buttons, menus, lists, tabs and dialogs.
  if (new URLSearchParams(window.location.search).has('menus')) return <MenusDemo />;
  // `?hud` shows bars, item grids and tooltips.
  if (new URLSearchParams(window.location.search).has('hud')) return <HudDemo />;
  // `?forms` shows text fields and the other form inputs.
  if (new URLSearchParams(window.location.search).has('forms')) return <FormsDemo />;
  // `?host` runs the UI over a game.
  if (new URLSearchParams(window.location.search).has('host')) return <HostDemo />;
  // `?atlas` shows the glyph sheet instead.
  return new URLSearchParams(window.location.search).has('atlas') ? <AtlasSheet /> : <RendererDemo />;
}
