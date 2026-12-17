'use client';

import React, { useState, useEffect } from 'react';
import { GitBranch, Code, ExternalLink, Shield, Server, CheckCircle2 } from 'lucide-react';

export default function CoolifyCodebaseTab() {
  const [reviewData, setReviewData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/coolify/github-review')
      .then(res => res.json())
      .then(data => {
        setReviewData(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="py-12 text-center text-slate-400">Loading Coolify codebase analysis...</div>;
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">Coolify Codebase Integration & GitHub Review</h2>
        <p className="text-sm text-slate-500 mt-1">
          Reviewing <span className="font-mono text-indigo-600">coolifyio/coolify</span> repository structure for seamless third-party OAuth2 and AI client access.
        </p>
      </div>

      {/* GitHub Repo Card */}
      <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-2xl p-6 shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-indigo-400" />
            <span className="font-mono text-sm font-bold text-indigo-200">coolifyio/coolify (main branch)</span>
            <span className="px-2 py-0.5 rounded-full text-xs bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Compatible</span>
          </div>
          <h3 className="text-lg font-bold">Seamless Third-Party Access & OAuth2 Architecture</h3>
          <p className="text-slate-300 text-sm max-w-2xl">
            {reviewData?.architectureOverview}
          </p>
        </div>
        <a
          href="https://github.com/coolifyio/coolify"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-sm font-medium transition-colors border border-white/10"
        >
          View on GitHub
          <ExternalLink className="w-4 h-4" />
        </a>
      </div>

      {/* Integration Modules */}
      <div>
        <h3 className="text-base font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <Shield className="w-5 h-5 text-indigo-600" />
          Proposed Core Modules for Coolify Codebase
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {reviewData?.integrationModules?.map((mod: any, idx: number) => (
            <div key={idx} className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 text-base">{mod.component}</span>
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                </div>
                <span className="inline-block font-mono text-xs text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md mt-2">
                  {mod.path}
                </span>
                <p className="text-sm text-slate-600 mt-3">{mod.description}</p>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 text-xs font-medium text-emerald-700">
                Status: {mod.status}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Sample Laravel Middleware code snippet */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-900 flex items-center gap-2">
            <Code className="w-5 h-5 text-indigo-600" />
            Laravel Middleware Patch for OAuth2 Scope Verification
          </h3>
          <span className="text-xs font-mono text-slate-400">App\Http\Middleware\VerifyOAuth2Scope.php</span>
        </div>
        <p className="text-sm text-slate-600">
          This middleware verifies incoming Bearer tokens from ChatGPT and Claude, ensuring requests possess the required scopes before executing Coolify API actions.
        </p>
        <pre className="bg-slate-900 text-slate-100 p-4 rounded-xl text-xs font-mono overflow-x-auto">
          {reviewData?.sampleLaravelMiddleware}
        </pre>
      </div>
    </div>
  );
}
