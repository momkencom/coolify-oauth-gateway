import { NextResponse } from 'next/server';

export async function GET() {
  const codebaseReview = {
    repository: 'coolifyio/coolify',
    branch: 'main',
    architectureOverview: 'Coolify is built with Laravel (PHP) and Livewire/Alpine.js. API routes are defined in routes/api.php and guarded by Sanctum token authentication.',
    integrationModules: [
      {
        component: 'OAuth2 Authorization Server',
        path: 'app/Http/Controllers/Api/OAuth2Controller.php',
        status: 'Proposed / Implemented via Custom Laravel Passport / Sanctum Extension',
        description: 'Adds /oauth/authorize, /oauth/token, /oauth/introspect, and /oauth/revoke endpoints to integrate seamlessly with Laravel user database.'
      },
      {
        component: 'MCP Server Middleware',
        path: 'app/Http/Middleware/VerifyMcpToken.php',
        status: 'Proposed',
        description: 'Validates Bearer tokens and checks required scopes (`mcp:execute`, `coolify:read`, `coolify:write`) before routing JSON-RPC requests.'
      },
      {
        component: 'Coolify API Resource Mappers',
        path: 'app/Http/Resources/ServerResource.php & ApplicationResource.php',
        status: 'Integrated',
        description: 'Exposes server metrics, deployment triggers, and container status in JSON format suitable for AI agent consumption.'
      }
    ],
    sampleLaravelMiddleware: `
// app/Http/Middleware/VerifyOAuth2Scope.php
namespace App\\Http\\Middleware;

use Closure;
use Illuminate\\Http\\Request;

class VerifyOAuth2Scope
{
    public function handle(Request $request, Closure $next, string $scope)
    {
        $token = $request->bearerToken();
        if (!$token || !auth()->guard('sanctum')->check()) {
            return response()->json(['error' => 'unauthorized'], 401);
        }
        
        $tokenScopes = auth()->guard('sanctum')->user()->currentAccessToken()->abilities ?? [];
        if (!in_array($scope, $tokenScopes) && !in_array('*', $tokenScopes)) {
            return response()->json(['error' => 'insufficient_scope'], 403);
        }

        return $next($request);
    }
}
`,
    chatgptCustomGptActionSchema: {
      openapi: '3.1.0',
      info: {
        title: 'Coolify MCP & AI Gateway API',
        version: '1.0.0'
      },
      servers: [{ url: 'https://app.coolify.io/api' }],
      paths: {
        '/v1/mcp': {
          post: {
            summary: 'Execute Model Context Protocol JSON-RPC command',
            operationId: 'executeMcpCommand',
            requestBody: {
              required: true,
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      jsonrpc: { type: 'string', example: '2.0' },
                      method: { type: 'string', example: 'tools/call' },
                      params: {
                        type: 'object',
                        properties: {
                          name: { type: 'string', example: 'list_servers' },
                          arguments: { type: 'object' }
                        }
                      },
                      id: { type: 'integer', example: 1 }
                    }
                  }
                }
              }
            },
            responses: {
              '200': { description: 'Successful execution' }
            }
          }
        }
      }
    }
  };

  return NextResponse.json(codebaseReview);
}
