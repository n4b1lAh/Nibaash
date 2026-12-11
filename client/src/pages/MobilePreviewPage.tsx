import { useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';

export function MobilePreviewPage() {
  const [deviceWidth, setDeviceWidth] = useState<number>(390);
  const [path, setPath] = useState<string>('/');

  const quickPages = [
    { label: 'Home / Rooms', path: '/' },
    { label: 'Tenants', path: '/tenants' },
    { label: 'Monthly Bills', path: '/billing' },
    { label: 'Payments', path: '/payments' },
    { label: 'Reports', path: '/reports' },
    { label: 'Users', path: '/users' },
  ];

  return (
    <div className="min-h-screen bg-slate-900 text-white flex flex-col">
      {/* Top Preview Toolbar */}
      <div className="bg-slate-950 border-b border-slate-800 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-extrabold text-teal-400">
          <Monitor className="w-5 h-5" />
          <span>Desktop + Mobile Side-by-Side Preview</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {quickPages.map((p) => (
            <button
              key={p.path}
              onClick={() => setPath(p.path)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                path === p.path
                  ? 'bg-teal-600 text-white'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <Smartphone className="w-4 h-4 text-teal-400" />
          {[
            { label: 'Small Android (360px)', w: 360 },
            { label: 'iPhone / Standard (390px)', w: 390 },
            { label: 'Large Phone (430px)', w: 430 },
          ].map((d) => (
            <button
              key={d.w}
              onClick={() => setDeviceWidth(d.w)}
              className={`px-2.5 py-1 rounded-lg font-bold ${
                deviceWidth === d.w ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>

      {/* Side-by-Side Live Iframes */}
      <div className="flex-1 flex flex-col lg:flex-row gap-4 p-4 overflow-hidden">
        {/* Desktop Frame */}
        <div className="flex-1 flex flex-col bg-white rounded-2xl overflow-hidden shadow-2xl border-2 border-slate-700 min-h-[75vh]">
          <div className="bg-slate-800 text-slate-200 px-3 py-1.5 text-xs font-bold flex items-center justify-between">
            <span>Desktop View</span>
            <span className="font-mono opacity-75">{path}</span>
          </div>
          <iframe
            key={`desktop-${path}`}
            src={path}
            title="Desktop View"
            className="w-full flex-1 border-0 bg-slate-100"
          />
        </div>

        {/* Mobile Phone Mockup Frame */}
        <div className="shrink-0 flex flex-col items-center justify-start">
          <div
            style={{ width: `${deviceWidth}px` }}
            className="bg-white rounded-[34px] overflow-hidden shadow-2xl border-[8px] border-slate-700 flex flex-col h-[82vh] max-h-[844px]"
          >
            <div className="bg-slate-900 text-slate-200 px-4 py-1.5 text-[11px] font-bold flex items-center justify-between">
              <span>Mobile ({deviceWidth}px)</span>
              <span>9:41 AM</span>
            </div>
            <iframe
              key={`mobile-${path}-${deviceWidth}`}
              src={path}
              title="Mobile View"
              className="w-full flex-1 border-0 bg-slate-100"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
