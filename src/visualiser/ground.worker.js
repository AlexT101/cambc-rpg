(function(){let e=1.6,t=0x56bc75e2d63100000;function n(e,t,n,r){let i=r>>1,a=new Uint8Array(t*n);for(let r=0;r<n;r++)for(let n=0;n<t;n++)if(e[r*t+n])for(let e=Math.max(0,n-i);e<=Math.min(t-1,n+i);e++)a[r*t+e]=1;let o=new Uint8Array(t*n);for(let e=0;e<n;e++)for(let r=0;r<t;r++)if(a[e*t+r])for(let a=Math.max(0,e-i);a<=Math.min(n-1,e+i);a++)o[a*t+r]=1;return o}let r=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];function i(e,t){if(e.length<=1)return!0;let n=[0],r=new Set([0]);for(;n.length;){let i=n.pop(),a=e[i]%t,o=(e[i]-a)/t;for(let i=0;i<e.length;i++){if(r.has(i))continue;let s=e[i]%t,c=(e[i]-s)/t;Math.abs(a-s)<=1&&Math.abs(o-c)<=1&&(r.add(i),n.push(i))}}return r.size===e.length}function a(e,t,n,a){let o=[];for(let r=0;r<n*a;r++)e[r]&&!t[r]&&o.push(r);for(;o.length;){let s=o.pop();if(!e[s])continue;let c=s%n,l=(s-c)/n,u=[];for(let[t,i]of r){let r=c+t,o=l+i;r>=0&&o>=0&&r<n&&o<a&&e[o*n+r]&&u.push(o*n+r)}if(u.length!==8&&i(u,n)){e[s]=0;for(let[i,s]of r){let r=c+i,u=l+s;r>=0&&u>=0&&r<n&&u<a&&e[u*n+r]&&!t[u*n+r]&&o.push(u*n+r)}}}}function o(e,t,n){let r=Math.min(1,Math.max(0,(n-e)/(t-e)));return r*r*(3-2*r)}function s(e,n,r,i,a,o){let s=0;a[0]=0,o[0]=-0x56bc75e2d63100000,o[1]=t;for(let r=1;r<n;r++){let n=(e[r]+r*r-(e[a[s]]+a[s]*a[s]))/(2*r-2*a[s]);for(;n<=o[s];)s--,n=(e[r]+r*r-(e[a[s]]+a[s]*a[s]))/(2*r-2*a[s]);s++,a[s]=r,o[s]=n,o[s+1]=t}s=0;for(let t=0;t<n;t++){for(;o[s+1]<t;)s++;let n=t-a[s];r[t]=n*n+e[a[s]],i[t]=a[s]}}function c(e,n,r){let i=new Float64Array(n*r),a=new Int32Array(n*r),o=new Int32Array(n*r),c=Math.max(n,r),l=new Float64Array(c),u=new Float64Array(c),d=new Int32Array(c),f=new Int32Array(c),p=new Float64Array(c+1);for(let a=0;a<n;a++){for(let i=0;i<r;i++)l[i]=e[i*n+a]?0:t;s(l,r,u,d,f,p);for(let e=0;e<r;e++)i[e*n+a]=u[e],o[e*n+a]=d[e]}let m=new Int32Array(n);for(let e=0;e<r;e++){for(let t=0;t<n;t++)l[t]=i[e*n+t],m[t]=o[e*n+t];s(l,n,u,d,f,p);for(let t=0;t<n;t++)i[e*n+t]=u[t],a[e*n+t]=d[t],o[e*n+t]=m[d[t]]}return{dist:i,featX:a,featY:o}}function l(r,i,s,l,u){let d=n(r,s,l,u),{dist:f,featX:p,featY:m}=c(d,s,l),h=e=>(Math.sqrt(f[e])-.5)/u,g=new Uint8Array(s*l),_=new Uint8Array(s*l);for(let e=0;e<l;e++)for(let n=0;n<s;n++){let r=e*s+n;if(!(d[r]||f[r]>=t))for(let[a,o]of[[1,0],[0,1]]){let c=n+a,u=e+o;if(c>=s||u>=l)continue;let v=u*s+c;if(d[v]||f[v]>=t)continue;let y=p[r]-p[v],b=m[r]-m[v];if(y*y+b*b<=8)continue;let x=p[r]+.5*Math.sign(n-p[r]),S=m[r]+.5*Math.sign(e-m[r]),C=p[v]+.5*Math.sign(c-p[v]),w=m[v]+.5*Math.sign(u-m[v]),T=(x-C)**2+(S-w)**2,E=Math.max((n-x)**2+(e-S)**2,(c-C)**2+(u-w)**2);if(!(T<=1*E))for(let e of[r,v]){if(!i[e])continue;g[e]=1;let t=h(e),n=t>.6?1.6:t>.25?1.8:1/0;T>n*n*E&&(_[e]=1)}}}a(g,_,s,l);let v=new Float32Array(s*l);for(let t=0;t<l;t++)for(let n=0;n<s;n++){let r=t*s+n;if(!g[r])continue;let i=h(r)+.5,a=1-o(1.3,9,i);if(a<=0)continue;let c=Math.min(1,Math.max(.5,.3*i+.15))*u,d=Math.ceil(e*c);for(let r=-d;r<=d;r++){let i=t+r;if(!(i<0||i>=l))for(let t=-d;t<=d;t++){let l=n+t;if(l<0||l>=s)continue;let u=a*(1-o(.1*c,e*c,Math.hypot(t,r))),d=i*s+l;u>v[d]&&(v[d]=u)}}}return v}let u=0x56bc75e2d63100000;function d(e,t,n,r,i){let a=0;r[0]=0,i[0]=-0x56bc75e2d63100000,i[1]=u;for(let n=1;n<t;n++){let t=(e[n]+n*n-(e[r[a]]+r[a]*r[a]))/(2*n-2*r[a]);for(;t<=i[a];)a--,t=(e[n]+n*n-(e[r[a]]+r[a]*r[a]))/(2*n-2*r[a]);a++,r[a]=n,i[a]=t,i[a+1]=u}a=0;for(let o=0;o<t;o++){for(;i[a+1]<o;)a++;let t=o-r[a];n[o]=t*t+e[r[a]]}}function f(e,t,n){let r=new Float64Array(t*n);for(let i=0;i<t*n;i++)r[i]=e[i]?0:u;let i=Math.max(t,n),a=new Float64Array(i),o=new Float64Array(i),s=new Int32Array(i),c=new Float64Array(i+1);for(let e=0;e<t;e++){for(let i=0;i<n;i++)a[i]=r[i*t+e];d(a,n,o,s,c);for(let i=0;i<n;i++)r[i*t+e]=o[i]}for(let e=0;e<n;e++){for(let n=0;n<t;n++)a[n]=r[e*t+n];d(a,t,o,s,c);for(let n=0;n<t;n++)r[e*t+n]=o[n]}return r}function p(e,t,n){let r=new Uint8Array(t*n),i=!1;for(let a=0;a<t*n;a++)r[a]=+!e[a],i||=e[a]!==0;let a=new Float32Array(t*n);if(!i)return a.fill(8);let o=f(e,t,n),s=f(r,t,n);for(let r=0;r<t*n;r++)a[r]=e[r]?-(Math.sqrt(s[r])-.5)/8:(Math.sqrt(o[r])-.5)/8;return a}function m(e){let t=Math.min(Math.abs(e),8)/8;return Math.round((.5+.5*Math.sign(e)*Math.sqrt(t))*255)}function h(e,t,n,r,i,a){let o=new Float32Array(t*n),s=r/2,c=[];for(let e=-r;e<=r;e++)c.push(Math.exp(-e*e/(2*s*s)));for(let s=0;s<n;s++)for(let l=0;l<t;l++){let u=0,d=0;for(let o=-r;o<=r;o++){let f=l+o*i,p=s+o*a;f<0||p<0||f>=t||p>=n||(u+=e[p*t+f]*c[o+r],d+=c[o+r])}o[s*t+l]=u/d}return o}function g(e,t,n,r,i){let a=e.slice(),o=(e,i)=>e>=0&&i>=0&&e<n&&i<r&&t[i*n+e]!==0;for(let e=0;e<r-1;e++)for(let t=0;t<n;t++)for(let n of[-1,1]){if(!o(t,e)||!o(t+n,e+1)||o(t+n,e)||o(t,e+1))continue;let r=(t+.5)*8,s=(e+.5)*8,c=Math.min(t,t+n)*8,l=e*8;for(let e=l;e<l+16;e++)for(let t=c;t<c+16;t++){let o=t+.5-r,c=e+.5-s,l=Math.min(1,Math.max(0,(o*n+c)/16)),u=o-l*n*8,d=c-l*8;u*u+d*d<=16&&(a[e*i+t]=1)}}return a}function _(e,t){return!!e&&e.originX===t.originX&&e.originY===t.originY&&e.tilesX===t.tilesX&&e.tilesY===t.tilesY&&e.kind.every((n,r)=>n===t.kind[r]&&e.cells[r]===t.cells[r])}function v({originX:e,originY:t,tilesX:n,tilesY:r,kind:i,cells:a}){let o=n*8,s=r*8,c=new Uint8Array(o*s),u=new Uint8Array(o*s),d=new Uint8Array(o*s);for(let e=0;e<s;e++){let t=Math.floor(e/8)*n;for(let n=0;n<o;n++){let r=i[t+Math.floor(n/8)];c[e*o+n]=+(r===1||r===2),u[e*o+n]=r===0?0:1,d[e*o+n]=+(r===2)}}let f=p(c,o,s),_=g(u,i,n,r,o),v=p(_,o,s),y=p(d,o,s),b=new Uint8Array(o*s);for(let e=0;e<s;e++){let t=Math.floor(e/8)*n;for(let n=0;n<o;n++)b[e*o+n]=a[t+Math.floor(n/8)]}let x=_.slice();for(let e=0;e<o*s;e++)b[e]||(x[e]=1);let S=h(h(l(x,b,o,s,8),o,s,3,1,0),o,s,3,0,1),C=new Uint8Array(o*s*4);for(let e=0;e<o*s;e++)C[e*4]=m(f[e]),C[e*4+1]=m(y[e]),C[e*4+2]=Math.round(S[e]*255),C[e*4+3]=m(v[e]);return{data:C,width:o,height:s,originX:e,originY:t}}function y(e,t,n){let r=Math.max(1,Math.floor(8192/t)),i=Math.max(r,Math.floor(65536/t));return n===0?Math.min(i,e*2):n>=2?Math.max(r,Math.floor(e/2)):e}let b=[[`grass`,`uGrassBase`],[`highlight`,`uGrassHighlight`],[`shade`,`uGrassShade`],[`wall`,`uGrassWall`],[`dirt`,`uDirtBase`],[`dirtDark`,`uDirtDark`],[`dirtDusty`,`uDirtDusty`],[`dirtMoss`,`uDirtMoss`],[`pebble`,`uPebble`],[`slab`,`uSlab`],[`flowerA`,`uFlowerA`],[`flowerB`,`uFlowerB`]];function x(e,t,n,r=4096){let i=Math.max(25,Math.min(100,Number.isFinite(n)?n:100))/100,a=Math.min(50,Math.min(4096,r)/Math.max(e,t,1))*i;return{texelsPerTile:a,width:Math.max(1,Math.ceil(e*a)),height:Math.max(1,Math.ceil(t*a))}}var S=`#version 300 es
precision highp float;

in vec2 aQuad;

void main() {
	gl_Position = vec4(aQuad * 2.0 - 1.0, 0.0, 1.0);
}
`,C=`#version 300 es
precision highp float;

uniform vec4 uFieldRect;
uniform sampler2D uField;
uniform vec3 uGrassBase;
uniform vec3 uGrassHighlight;
uniform vec3 uGrassShade;
uniform vec3 uGrassWall;
uniform vec3 uDirtBase;
uniform vec3 uDirtDark;
uniform vec3 uDirtDusty;
uniform vec3 uDirtMoss;
uniform vec3 uPebble;
uniform vec3 uSlab;
uniform vec3 uFlowerA;
uniform vec3 uFlowerB;
uniform float uFlowers;
uniform vec2 uBakeOrigin;
uniform float uBakeTexelsPerTile;
uniform sampler2D uWear;
out vec4 finalColor;

const float uSeed = 0.0;
const float uDirt = 0.0;
const float uWarp = 1.0;
const float uTexture = 1.0;

const float FIELD_RANGE = 8.0;
const mat2 ROT = mat2(0.8, -0.6, 0.6, 0.8);
const vec3 LIGHT = normalize(vec3(-0.55, 0.65, 0.75));

// ---------------------------------------------------------------- noise

float hash(vec2 point) {
	vec3 p = fract(vec3(point.xyx) * 0.1031);
	p += dot(p, p.yzx + 33.33);
	return fract((p.x + p.y) * p.z);
}

float noise(vec2 point) {
	vec2 cell = floor(point);
	vec2 t = fract(point);
	t = t * t * (3.0 - 2.0 * t);
	return mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), t.x),
		mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0)), t.x), t.y);
}

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.xx + p3.yz) * p3.zy);
}

// Gradient noise, roughly [-0.7, 0.7].
float gnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	vec2 ga = hash22(i) * 2.0 - 1.0;
	vec2 gb = hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0;
	vec2 gc = hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0;
	vec2 gd = hash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0;
	return mix(
		mix(dot(ga, f), dot(gb, f - vec2(1.0, 0.0)), u.x),
		mix(dot(gc, f - vec2(0.0, 1.0)), dot(gd, f - vec2(1.0, 1.0)), u.x),
		u.y
	);
}

// Rotated octaves so nothing lines up with the tile axes.
float fbm(vec2 p, int octaves) {
	float sum = 0.0;
	float amp = 0.5;
	for (int i = 0; i < 6; i++) {
		if (i >= octaves) break;
		sum += amp * gnoise(p);
		p = ROT * p * 2.03 + vec2(1.7, 9.2);
		amp *= 0.5;
	}
	return sum * 1.4;
}

// x: distance to nearest feature, y: edge distance (F2 - F1), z: cell id, w: unused
// r: offset from nearest feature point to p
vec4 voronoi(vec2 p, out vec2 r) {
	vec2 n = floor(p);
	vec2 f = fract(p);
	float md = 8.0;
	float md2 = 8.0;
	vec2 id = vec2(0.0);
	r = vec2(0.0);
	for (int j = -1; j <= 1; j++) {
		for (int i = -1; i <= 1; i++) {
			vec2 g = vec2(float(i), float(j));
			vec2 o = hash22(n + g);
			vec2 d = g + o - f;
			float dd = dot(d, d);
			if (dd < md) {
				md2 = md;
				md = dd;
				id = n + g;
				r = -d;
			} else if (dd < md2) {
				md2 = dd;
			}
		}
	}
	return vec4(sqrt(md), sqrt(md2) - sqrt(md), hash12(id * 1.37 + 3.1), 0.0);
}

// ---------------------------------------------------------------- map fields

float decodeField(float e) {
	float s = e * 2.0 - 1.0;
	return sign(s) * s * s * FIELD_RANGE;
}

// x = wall SDF, y = grass SDF (tiles, negative inside)
vec2 fields(vec2 p) {
	vec4 t = texture(uField, (p - uFieldRect.xy) / uFieldRect.zw);
	return vec2(decodeField(t.r), decodeField(t.g));
}

// Obstacle SDF with diagonally touching obstacles bridged, for corridor detection.
float corridorField(vec2 p) {
	return decodeField(texture(uField, (p - uFieldRect.xy) / uFieldRect.zw).a);
}

// Path wear at which medial-axis paths render as fully worn soil.
const float PATH_FULL_WEAR = 0.6;
// Widest wall-edge grass strip a medial path is faded by, so open-ground lanes keep their full width.
const float THROUGH_EDGE_MAX = 1.2;

// Path wear along the pruned medial axis of the free space.
float traffic(vec2 p) {
	return texture(uField, (p - uFieldRect.xy) / uFieldRect.zw).b;
}

// ---------------------------------------------------------------- materials

vec3 grassColor(vec2 sp, out float height) {
	vec3 mid = uGrassBase;
	// The highlight colour drives the broad grass light and blade tips.
	vec3 sun = uGrassHighlight;
	vec3 shade = uGrassShade;

	float tone = fbm(sp * 0.22 + 40.0, 4);
	vec3 col = mix(mid, shade, smoothstep(0.0, 0.55, tone));
	col = mix(col, sun, smoothstep(-0.05, 0.5, -tone));

	float clumps = fbm(sp * 4.5 + 13.0, 3);
	col *= 1.0 + 0.04 * uTexture * clumps;

	height = 0.5 * clumps;
	return col;
}

vec3 dirtColor(vec2 sp, float along, float trail, float mossy, float wallRim, float nearWall, out float height) {
	vec3 warm = uDirtBase;
	vec3 dark = uDirtDark;
	vec3 dusty = uDirtDusty;

	vec3 col = mix(warm, dark, smoothstep(-0.4, 0.4, fbm(sp * 0.55 + 70.0, 4)));
	col = mix(col, dusty, trail * 0.45 * smoothstep(-0.3, 0.4, fbm(sp * 1.1 + 2.0, 3)));
	col = mix(col, uDirtMoss, mossy * 0.4);

	// Trodden streaks running parallel to nearby walls.
	float streak = gnoise(vec2(along * 140.0, dot(sp, vec2(0.6, 0.8)) * 0.7))
		+ 0.5 * gnoise(vec2(along * 320.0 + 5.0, dot(sp, vec2(0.8, -0.6)) * 1.5));
	col *= 1.0 + 0.08 * streak * nearWall * uTexture;
	col = mix(col, dark * 0.92, wallRim * 0.4);

	float grain = fbm(sp * 11.0 + 9.0, 3);
	float fineGrain = gnoise(sp * 38.0);
	col *= 1.0 + uTexture * (0.07 * grain + 0.035 * fineGrain);

	// Hairline cracks in dry, trodden soil.
	vec2 rr;
	vec4 cracks = voronoi(ROT * sp * 1.6 + 11.0, rr);
	float crack = (1.0 - smoothstep(0.0, 0.035, cracks.y)) * (1.0 - mossy) * (0.4 + 0.6 * trail);
	col *= 1.0 - 0.07 * crack * uTexture;

	height = 0.4 * grain;

	// Pebbles: two scales, denser against walls.
	for (int layer = 0; layer < 2; layer++) {
		float scale = layer == 0 ? 2.6 : 6.5;
		float radius = layer == 0 ? 0.26 : 0.22;
		vec2 off;
		vec4 v = voronoi(ROT * sp * scale + float(layer) * 31.0, off);
		float density = layer == 0 ? 0.95 - 0.25 * nearWall : 0.88 - 0.3 * nearWall;
		if (v.z > density) {
			float r = radius * (0.65 + 0.7 * fract(v.z * 17.0));
			float m = smoothstep(r, r * 0.55, v.x);
			vec2 n2 = off / r;
			vec3 n = normalize(vec3(n2 * 1.3, sqrt(max(0.0, 1.0 - dot(n2, n2)))));
			float lit = 0.94 + 0.08 * dot(n, LIGHT);
			vec3 stone = mix(col, uPebble, 0.45) * mix(1.06, 0.94, fract(v.z * 7.0));
			// contact shadow just below/right of each stone
			float shadow = smoothstep(r * 1.35, r * 0.8, length(off + vec2(0.06, 0.08) * r / 0.25)) * (1.0 - m);
			col *= 1.0 - 0.05 * shadow * uTexture;
			col = mix(col, stone * lit, m * 0.8 * uTexture);
			height += m * 0.6;
		}
	}
	return col;
}

// ---------------------------------------------------------------- grass blades

// Domain warp so field contours never trace tile edges.
vec2 warpedPos(vec2 p, vec2 sp) {
	vec2 warpA = vec2(fbm(sp * 0.33, 4), fbm(sp * 0.33 + vec2(5.2, 1.3), 4));
	vec2 warpB = vec2(fbm(sp * 1.4 + 3.0, 3), fbm(sp * 1.4 + 8.0, 3));
	return p + uWarp * (0.75 * warpA + 0.22 * warpB);
}

// Radius of the largest clear disc (up to ~1.5 tiles) that covers q, given its own clearance cw.
float localThickness(vec2 q, float cw) {
	float thickness = cw;
	for (int k = 1; k <= 6; k++) {
		float r = 0.25 * float(k);
		for (int i = 0; i < 12; i++) {
			float a = (float(i) + 0.5 * float(k & 1)) * 0.5235988;
			float c = corridorField(q + r * vec2(cos(a), sin(a)));
			thickness = max(thickness, mix(cw, c, smoothstep(r - 0.2, r, c)));
		}
	}
	return thickness;
}

// Path wear at warped position q: 0 on open grass, 1 and above on worn soil.
float corridorWear(vec2 q, vec2 sp) {
	// Near the medial axis between facing walls the wall SDF gradient collapses.
	// Sampling at a step proportional to the wall distance makes the
	// worn band scale with corridor width; open ground and lone walls read ~1.
	float cw = corridorField(q);
	float hStep = clamp(0.9 * max(cw, 0.0), 0.2, 5.0);
	float gx = corridorField(q + vec2(hStep, 0.0)) - corridorField(q - vec2(hStep, 0.0));
	float gy = corridorField(q + vec2(0.0, hStep)) - corridorField(q - vec2(0.0, hStep));
	// Local corridor half-width: the radius of the largest clear disc covering q, so it
	// varies smoothly even where the wall gradient is degenerate. The grass-to-path fade widens with it.
	float halfWidth = localThickness(q, cw);
	if (halfWidth > 1.4) {
		// Beyond the disc search, march away from the nearest wall and keep the largest clearance.
		vec2 away = vec2(gx, gy) / max(length(vec2(gx, gy)), 1e-4);
		for (int i = 1; i <= 5; i++) halfWidth = max(halfWidth, corridorField(q + away * (0.8 * float(i))));
	}
	float edgeEnd = 0.45 + 0.6 * max(halfWidth, 1.0) - 0.15 * (1.0 - smoothstep(1.0, 2.0, halfWidth));
	// Through-traffic: tiles many shortest paths squeeze through, relative to
	// the same tile on an obstacle-free map. Lets lanes cross open ground.
	float through = traffic(q + 0.15 * vec2(fbm(sp * 1.3 + 61.0, 2), fbm(sp * 1.3 + 17.0, 2)));
	through = min(through / PATH_FULL_WEAR, 1.0);
	// Medial paths reach into 1-wide gaps, where the wall-edge grass would otherwise close over them.
	float narrow = smoothstep(0.5, 1.0, halfWidth);
	float throughFade = smoothstep(mix(0.02, 0.15, narrow), mix(0.18, min(edgeEnd, THROUGH_EDGE_MAX), narrow), cw);
	return through * throughFade;
}

// Ragged grass-to-soil edge value at tile position p; soil starts around 0.45.
float grassEdgeAt(vec2 p) {
	vec2 sp = p + uSeed * vec2(31.7, 17.3);
	return texture(uWear, (p - uFieldRect.xy) / uFieldRect.zw).r + 0.22 * fbm(sp * 2.6 + 9.0, 3);
}

// Blade spacing and size, in tiles.
const float BLADE_CELL = 0.18;
const float BLADE_HALF_WIDTH = 0.05;

// Slowly waxing and waning grass thickness.
float grassDensity(vec2 pos) {
	return smoothstep(-0.45, 0.45, fbm(pos * 0.3 + 83.0, 3));
}

// Painted grass: soft, overlapping blade strokes leaning with a slowly drifting comb,
// thickest along path and wall edges and leaning over the soil.
// Seeded per layer so layers interleave. x: stroke light from dark root to lit tip, y: coverage.
vec2 grassBlades(vec2 p, vec2 warp, float cellSize, float seed) {
	vec2 cell = floor(p / cellSize);
	vec2 hit = vec2(0.0);
	float comb = 0.25 + 0.45 * fbm(p * 0.12 + 31.0, 2);
	for (int j = 0; j >= -2; j--) {
		for (int i = -1; i <= 1; i++) {
			vec2 c = cell + vec2(float(i), float(j));
			vec2 sc = c + seed;
			vec2 h = hash22(sc + 41.0);
			vec2 base = (c + 0.15 + 0.7 * h) * cellSize;
			vec4 t = texture(uField, (base + warp - uFieldRect.xy) / uFieldRect.zw);
			float wall = decodeField(t.r);
			float wallEdge = 1.0 - smoothstep(0.4, 1.1, wall);
			// Grass thins and shortens toward worn soil, leaving stray tufts on the path.
			float edge = grassEdgeAt(base);
			float thin = 1.0 - smoothstep(0.3, 0.5, edge + 0.12 * (h.y - 0.5));
			float density = max(max(mix(0.7, 1.0, grassDensity(base)), 0.67 * wallEdge) * thin, 0.03 * (1.0 - smoothstep(0.5, 0.75, edge)))
				* smoothstep(-0.05, 0.05, wall);
			if (hash12(sc * 1.7 + 5.0) > density) continue;

			vec2 d = p - base;
			int count = 4 + int(hash12(sc * 3.1 + 17.0) * 1.99);
			float lean = comb + (h.x - 0.5) * 0.3;
			for (int k = 0; k < 5; k++) {
				if (k >= count) break;
				float kh = hash12(sc * 7.3 + float(k) * 13.1);
				float a = (float(k) - 0.5 * float(count - 1)) * 0.22 + lean + (kh - 0.5) * 0.2;
				vec2 dir = vec2(sin(a), cos(a));
				float len = cellSize * (0.8 + 0.5 * kh) * mix(0.6, 1.0, density) * mix(0.5, 1.0, thin);
				float along = dot(d, dir);
				if (along < 0.0 || along > len) continue;
				float s = along / len;
				float across = dot(d, vec2(dir.y, -dir.x)) - 0.3 * sign(a) * s * s * len;
				float u = abs(across) / max(BLADE_HALF_WIDTH * (1.0 - s), 1e-4);
				float cover = 1.0 - smoothstep(0.5, 1.0, u);
				hit.x = mix(hit.x, mix(0.15, 1.0, s) * (0.75 + 0.25 * kh), cover);
				hit.y = max(hit.y, cover);
			}
		}
	}
	return hit;
}

// ---------------------------------------------------------------- main

void main() {
	// Both passes and the transferred RGBA bytes use increasing map Y, with no bitmap flip.
	vec2 p = uBakeOrigin + (floor(gl_FragCoord.xy) + 0.5) / uBakeTexelsPerTile;
	vec2 sp = p + uSeed * vec2(31.7, 17.3);

	vec2 q = warpedPos(p, sp);

#ifdef GROUND_WEAR_PASS
	// Evaluate the expensive corridor search once at field resolution, rather than
	// repeating it for every blade candidate in every full-resolution colour pixel.
	finalColor = vec4(corridorWear(q, sp), 0.0, 0.0, 1.0);
#else

	vec2 f = fields(q);
	float w = f.x;
	float g = f.y;

	float wPos = max(w, 0.0);
	float rimWidth = 0.55 * clamp(0.5 + fbm(sp * 0.6 + 44.0, 3), 0.25, 1.4);
	float wallRim = exp(-wPos / rimWidth);
	float nearWall = exp(-wPos / 2.2);

	float corridor = texture(uWear, (p - uFieldRect.xy) / uFieldRect.zw).r;
	float corridorFade = 1.0;
	float along = 0.05 * w;

	// Worn, dusty stretches of soil (map-independent).
	float trail = smoothstep(0.0, 0.5, fbm(sp * 0.16 + 23.0, 3));

	// Open ground is all grass; only corridors between obstacles wear to soil,
	// with a crisp, ragged edge where they open out.
	float fray = 0.22 * fbm(sp * 2.6 + 9.0, 3);
	float dirtMix = smoothstep(0.45, 0.55, corridor + fray) * corridorFade;
	float mossy = 1.0 - dirtMix;

	float grassHeight;
	float dirtHeight;
	vec3 grassCol = grassColor(sp, grassHeight);
	vec3 dirtCol = dirtColor(sp, along, trail, mossy, wallRim, nearWall, dirtHeight);

	vec3 col = mix(grassCol, dirtCol, dirtMix);

	// Sparse flat stone slabs, more common on bare soil; grass creeps over their edges.
	vec2 slabOff;
	vec4 slab = voronoi(ROT * sp * 0.85 + 77.0, slabOff);
	float slabChance = mix(0.993, 0.95, dirtMix) - 0.03 * wallRim;
	float slabEdge = slab.y - 0.16 + 0.06 * fbm(sp * 5.0 + 9.0, 2) + 0.04 * (1.0 - dirtMix) * gnoise(sp * 14.0);
	float slabMask = step(slabChance, slab.z) * smoothstep(0.0, 0.03, slabEdge) * smoothstep(0.2, 0.6, w);
	float slabRim = step(slabChance, slab.z) * (1.0 - smoothstep(0.0, 0.07, abs(slabEdge))) * smoothstep(0.2, 0.6, w);
	vec3 slabCol = uSlab * (0.9 + 0.18 * fract(slab.z * 13.0)) * (1.0 + 0.06 * fbm(sp * 6.0 + 3.0, 3) * uTexture);
	slabCol *= 1.0 + 0.05 * smoothstep(0.1, 0.35, slabEdge);
	col *= 1.0 - 0.12 * slabRim * (1.0 - slabMask);
	col = mix(col, slabCol, slabMask);

	// Grass is painted as soft overlapping blades: shaded between strokes, lit at the tips,
	// with more contrast where it grows thick and a smooth mown look where it thins.
	float thickness = grassDensity(p);
	vec3 hiTint = uGrassHighlight / max(uGrassBase, vec3(1.0 / 255.0));
	vec3 grassLo = grassCol * mix(vec3(0.98, 1.0, 0.98), vec3(0.86, 0.92, 0.92), thickness);
	vec3 grassHi = grassCol * mix(vec3(1.0) + 0.2 * (hiTint - 1.0), vec3(1.04) + 0.56 * (hiTint - 1.0), thickness);
	// Smooth rolling volume, lit from the same side as the wall shadows.
	float rollC = fbm(sp * 0.9 + 71.0, 3);
	vec2 rollGrad = vec2(fbm((sp + vec2(0.15, 0.0)) * 0.9 + 71.0, 3), fbm((sp + vec2(0.0, 0.15)) * 0.9 + 71.0, 3)) - rollC;
	float rollLit = clamp(dot(rollGrad / 0.15, vec2(0.7071)) * 0.5, -1.0, 1.0);
	float clumpShade = 1.0 + mix(0.4, 1.0, thickness) * (0.12 * rollLit + 0.08 * rollC);
	// The grass mass thins out before the path, so soil shows between the edge blades.
	float grassEdge = corridor + fray;
	float grassBase = 1.0 - smoothstep(0.3, 0.52, grassEdge + 0.12 * fbm(sp * 5.0 + 3.0, 2));
	col *= 1.0 - 0.15 * dirtMix * (1.0 - smoothstep(0.45, 0.85, grassEdge));
	col = mix(col, grassLo * clumpShade, grassBase);
	// A shaded back layer of blades under a lit front layer gives the grass depth.
	vec2 backBlade = grassBlades(p, q - p, 0.15, 113.0);
	col = mix(col, mix(grassLo * 0.9, grassLo * 1.12, backBlade.x) * clumpShade, backBlade.y);
	vec2 blade = grassBlades(p, q - p, BLADE_CELL, 0.0);
	col = mix(col, mix(grassLo, grassHi, blade.x) * clumpShade, blade.y);

	vec2 rr;
	vec4 fl = voronoi(ROT * ROT * sp * 3.0 + 57.0, rr);
	float flower = smoothstep(0.17, 0.12, fl.x) * step(0.975, fl.z) * grassBase * uFlowers * uTexture;
	vec3 petal = mix(uFlowerA, uFlowerB, step(0.9875, fl.z));
	petal *= mix(1.0, 1.15, smoothstep(0.08, 0.0, fl.x));
	col = mix(col, petal * clumpShade, 0.9 * flower);

	// Ambient occlusion and cast shadows from walls and bushes alike.
	col *= 1.0 - 0.16 * exp(-wPos / 0.4) - 0.05 * nearWall;
	float wallShadow = 1.0 - smoothstep(-0.15, 0.45, fields(q - vec2(0.45, 0.45)).x);
	col *= 1.0 - 0.13 * wallShadow;
	col = mix(
		col,
		col * (uGrassWall / max(uGrassBase, vec3(1.0 / 255.0))),
		0.4 * exp(-wPos / 0.8) * (1.0 - dirtMix)
	);

	// Large soft light variation, like cloud shade.
	col *= 0.93 + 0.14 * (fbm(sp * 0.045 + 90.0, 3) + 0.5);

	// Under walls (not bushes): dark packed rock soil, normally covered by wall art.
	col = mix(col, vec3(0.20, 0.19, 0.15) * (1.0 + 0.1 * fbm(sp * 3.0, 3)), smoothstep(0.0, -0.3, w) * smoothstep(-0.05, 0.05, g));

	finalColor = vec4(col, 1.0);
#endif
}
`;async function w(e,t,n,r){let i=new Uint8Array(t*n*4),a=Math.max(1,Math.floor(65536/t));for(let o=0;o<n;o+=a){if(r())throw Error(`Ground bake superseded.`);if(e.isContextLost())throw Error(`Ground GPU context lost during readback.`);e.readPixels(0,o,t,Math.min(a,n-o),e.RGBA,e.UNSIGNED_BYTE,i,o*t*4),await new Promise(e=>setTimeout(e,4))}return{width:t,height:n,data:i}}let T=globalThis,E=()=>new Promise(e=>setTimeout(e,4)),D=!1;var O=class{canvas=new OffscreenCanvas(1,1);gl;colour;wear;fieldTexture;wearTexture;framebuffer;terrain;constructor(){let e=this.canvas.getContext(`webgl2`,{alpha:!1,antialias:!1,depth:!1,stencil:!1,preserveDrawingBuffer:!0});if(!e)throw Error(`This browser cannot generate ground textures with WebGL in a worker.`);this.gl=e,this.colour=this.program(C),this.wear=this.program(C.replace(`#version 300 es`,`#version 300 es
#define GROUND_WEAR_PASS`)),this.fieldTexture=this.texture(0),this.wearTexture=this.texture(1),this.framebuffer=e.createFramebuffer();let t=e.createBuffer();e.bindBuffer(e.ARRAY_BUFFER,t),e.bufferData(e.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),e.STATIC_DRAW),e.enableVertexAttribArray(0),e.vertexAttribPointer(0,2,e.FLOAT,!1,0,0)}async program(e){let t=this.gl,n=t.getExtension(`KHR_parallel_shader_compile`),r=(e,n)=>{let r=t.createShader(e);return t.shaderSource(r,n),t.compileShader(r),r},i=r(t.VERTEX_SHADER,S),a=r(t.FRAGMENT_SHADER,e),o=t.createProgram();if(t.attachShader(o,i),t.attachShader(o,a),t.bindAttribLocation(o,0,`aQuad`),t.linkProgram(o),t.flush(),n){for(;!t.getProgramParameter(o,n.COMPLETION_STATUS_KHR);)if(await E(),t.isContextLost())throw Error(`Ground GPU context lost during shader compilation.`)}else await E();if(t.deleteShader(i),t.deleteShader(a),!t.getProgramParameter(o,t.LINK_STATUS)){let e=t.getProgramInfoLog(o);throw t.deleteProgram(o),Error(`Ground shader: ${e}`)}return o}texture(e){let t=this.gl,n=t.createTexture();return t.activeTexture(t.TEXTURE0+e),t.bindTexture(t.TEXTURE_2D,n),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),n}uniforms(e,t,n,r,i){let a=this.gl;a.useProgram(e),a.uniform1i(a.getUniformLocation(e,`uField`),0),a.uniform1i(a.getUniformLocation(e,`uWear`),1),a.uniform4f(a.getUniformLocation(e,`uFieldRect`),t.originX,t.originY,t.tilesX,t.tilesY),a.uniform2f(a.getUniformLocation(e,`uBakeOrigin`),n,r),a.uniform1f(a.getUniformLocation(e,`uBakeTexelsPerTile`),i)}async draw(e,t,n=!0){let r=this.gl;r.viewport(0,0,e,t),r.enable(r.SCISSOR_TEST);let i=Math.max(1,Math.floor(8192/e));try{for(let a=0;a<t;){let o=Math.min(i,t-a);if(n&&D)throw Error(`Ground bake superseded.`);r.scissor(0,a,e,o),r.drawArrays(r.TRIANGLE_STRIP,0,4);let s=r.fenceSync(r.SYNC_GPU_COMMANDS_COMPLETE,0);if(!s)throw Error(`Ground GPU context lost.`);r.flush();let c=performance.now(),l=0;try{for(;;){await E();let e=r.clientWaitSync(s,0,0);if(e===r.ALREADY_SIGNALED||e===r.CONDITION_SATISFIED)break;if(++l,e===r.WAIT_FAILED||performance.now()-c>3e4)throw Error(`Ground GPU generation did not complete.`)}}finally{r.deleteSync(s)}a+=o,i=y(i,e,l)}}finally{r.disable(r.SCISSOR_TEST)}}async bake(e){let{gl:t}=this,{terrain:n}=e,[r,i]=await Promise.all([this.colour,this.wear]);if(t.isContextLost())throw Error(`Ground GPU context lost. Reload to retry.`);let a=0;if(!_(this.terrain,n)){let e=performance.now(),r=v(n);if(t.activeTexture(t.TEXTURE0),t.bindTexture(t.TEXTURE_2D,this.fieldTexture),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,r.width,r.height,0,t.RGBA,t.UNSIGNED_BYTE,r.data),t.activeTexture(t.TEXTURE1),t.bindTexture(t.TEXTURE_2D,this.wearTexture),t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,r.width,r.height,0,t.RGBA,t.UNSIGNED_BYTE,null),t.bindFramebuffer(t.FRAMEBUFFER,this.framebuffer),t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.TEXTURE_2D,this.wearTexture,0),t.checkFramebufferStatus(t.FRAMEBUFFER)!==t.FRAMEBUFFER_COMPLETE)throw Error(`Ground field texture is too large for this device.`);t.bindTexture(t.TEXTURE_2D,null),this.uniforms(i,n,n.originX,n.originY,8),await this.draw(r.width,r.height,!1),t.bindTexture(t.TEXTURE_2D,this.wearTexture),this.terrain=n,a=performance.now()-e}let o=performance.now(),s=n.originX+2,c=n.originY+2,{width:l,height:u,texelsPerTile:d}=x(n.tilesX-4,n.tilesY-4,e.resolution,t.getParameter(t.MAX_TEXTURE_SIZE));this.canvas.width=l,this.canvas.height=u,t.bindFramebuffer(t.FRAMEBUFFER,null),this.uniforms(r,n,s,c,d);for(let[n,i]of b){let a=e.palette[n];t.uniform3f(t.getUniformLocation(r,i),(a>>16&255)/255,(a>>8&255)/255,(a&255)/255)}t.uniform1f(t.getUniformLocation(r,`uFlowers`),+!!e.palette.flowers),await this.draw(l,u);let f=await w(t,l,u,()=>D);return this.canvas.width=this.canvas.height=1,{id:e.id,pixels:f,originX:s,originY:c,texelsPerTile:d,fieldMs:a,bakeMs:performance.now()-o}}};let k;T.onmessage=async({data:e})=>{if(`cancel`in e){D=!0;return}D=!1;try{k??=new O;let t=await k.bake(e);T.postMessage(t,[t.pixels.data.buffer])}catch(t){T.postMessage({id:e.id,error:t instanceof Error?t.message:String(t)})}}})();