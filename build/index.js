#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, } from "@modelcontextprotocol/sdk/types.js";
const API_KEY = process.env.AMAP_MAPS_API_KEY;
if (!API_KEY) {
    process.stderr.write("AMAP_MAPS_API_KEY is not set\n");
    process.exit(1);
}
const BASE = "https://restapi.amap.com";
async function amapGet(path, params) {
    const url = new URL(BASE + path);
    url.searchParams.set("key", API_KEY);
    for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== "")
            url.searchParams.set(k, v);
    }
    const res = await fetch(url.toString());
    if (!res.ok)
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    return res.json();
}
// ─── Tool definitions ──────────────────────────────────────────────────────
const TOOLS = [
    // 1. 地理编码
    {
        name: "maps_geo",
        description: "地理编码：将结构化地址转换为高德经纬度坐标（GCJ-02）。支持中文地址、地标名称。",
        inputSchema: {
            type: "object",
            properties: {
                address: { type: "string", description: '待解析的地址，如"北京市朝阳区阜通东大街6号"或地标名称' },
                city: { type: "string", description: "（可选）指定城市，可填城市名或 adcode，用于提升解析精度" },
            },
            required: ["address"],
        },
    },
    // 2. 逆地理编码
    {
        name: "maps_regeocode",
        description: "逆地理编码：将高德经纬度坐标（GCJ-02）转换为详细结构化地址和行政区划信息。",
        inputSchema: {
            type: "object",
            properties: {
                location: { type: "string", description: '经纬度坐标，格式"经度,纬度"，如"116.480881,39.989410"' },
            },
            required: ["location"],
        },
    },
    // 3. IP 定位
    {
        name: "maps_ip_location",
        description: "根据 IP 地址查询所在城市及大致范围。",
        inputSchema: {
            type: "object",
            properties: {
                ip: { type: "string", description: "待定位的 IPv4 地址" },
            },
            required: ["ip"],
        },
    },
    // 4. 天气查询
    {
        name: "maps_weather",
        description: "查询指定城市未来几天的天气预报。",
        inputSchema: {
            type: "object",
            properties: {
                city: { type: "string", description: "城市名称或 adcode（行政区划代码）" },
            },
            required: ["city"],
        },
    },
    // 5. POI 关键词搜索（搜索 2.0，v5）
    {
        name: "maps_text_search",
        description: "根据关键词搜索 POI（兴趣点），如餐厅、加油站、景点等。（搜索POI 2.0，v5接口）",
        inputSchema: {
            type: "object",
            properties: {
                keywords: { type: "string", description: '搜索关键词，如"北京大学"、"附近的咖啡"' },
                types: { type: "string", description: '（可选）POI 类型代码，多个用"|"分隔，如"050100|050200"' },
                region: { type: "string", description: "（可选）搜索区划，增加指定区域内数据召回权重，可填 citycode、adcode 或城市名（如北京市）" },
                city_limit: { type: "string", description: "（可选）是否严格限定在 region 指定区域内搜索，true/false，默认 false" },
                show_fields: { type: "string", description: '（可选）额外返回字段，多个用","分隔。可选：business（营业时间/评分/电话）、children（子POI）、indoor（室内地图）、navi（导航入口坐标）、photos（图片）' },
                page_num: { type: "string", description: "（可选）页码，默认 1" },
                page_size: { type: "string", description: "（可选）每页结果数，默认 10，最大 25" },
            },
            required: ["keywords"],
        },
    },
    // 6. POI 周边搜索（搜索 2.0，v5）
    {
        name: "maps_around_search",
        description: "以某坐标为中心，在指定半径内搜索周边 POI。（搜索POI 2.0，v5接口）",
        inputSchema: {
            type: "object",
            properties: {
                location: { type: "string", description: '中心点坐标，格式"经度,纬度"' },
                keywords: { type: "string", description: "（可选）搜索关键词" },
                types: { type: "string", description: '（可选）POI 类型代码，多个用"|"分隔' },
                radius: { type: "string", description: "（可选）搜索半径，单位米，默认 5000，最大 50000" },
                sortrule: { type: "string", description: "（可选）排序规则：distance（按距离，默认）、weight（综合排序）" },
                region: { type: "string", description: "（可选）搜索区划，增加指定区域内数据召回权重" },
                city_limit: { type: "string", description: "（可选）是否严格限定在 region 区域内，true/false，默认 false" },
                show_fields: { type: "string", description: '（可选）额外返回字段，多个用","分隔。可选：business、children、indoor、navi、photos' },
                page_num: { type: "string", description: "（可选）页码，默认 1" },
                page_size: { type: "string", description: "（可选）每页结果数，默认 10，最大 25" },
            },
            required: ["location"],
        },
    },
    // 7. POI 详情（搜索 2.0，v5）
    {
        name: "maps_search_detail",
        description: "根据 POI ID 查询详细信息，包括地址、电话、营业时间、照片等。支持一次传入多个 ID。（搜索POI 2.0，v5接口）",
        inputSchema: {
            type: "object",
            properties: {
                id: { type: "string", description: 'POI ID，由关键词搜索或周边搜索返回；支持多个，用"|"分隔，最多 10 个' },
                show_fields: { type: "string", description: '（可选）额外返回字段，多个用","分隔。可选：business（营业时间/评分/电话）、children（子POI）、indoor（室内地图）、navi（导航入口坐标）、photos（图片）' },
            },
            required: ["id"],
        },
    },
    // 8. 驾车路径规划 v5
    {
        name: "maps_direction_driving",
        description: "驾车路径规划（路径规划 2.0，v5 接口）。支持途经点、算路策略、车牌限行规避、避让区域等。",
        inputSchema: {
            type: "object",
            properties: {
                origin: { type: "string", description: '起点坐标，格式"经度,纬度"' },
                destination: { type: "string", description: '终点坐标，格式"经度,纬度"' },
                origin_id: { type: "string", description: "（可选）起点 POI ID，填写可提升规划精度" },
                destination_id: { type: "string", description: "（可选）终点 POI ID，填写可提升规划精度" },
                destination_type: { type: "string", description: '（可选）终点 POI 类别，如"餐饮"' },
                strategy: {
                    type: "string",
                    description: "（可选）算路策略，默认 32（高德推荐）。可选：0 速度优先、1 费用优先、2 常规最快、32 高德推荐、33 躲避拥堵、34 高速优先、35 不走高速、36 少收费、37 大路优先、38 速度最快、39-45 组合策略",
                },
                waypoints: { type: "string", description: '（可选）途经点坐标串，多个用英文分号分隔，最多 16 个，格式"经度,纬度;经度,纬度"' },
                avoidpolygons: { type: "string", description: "（可选）避让区域坐标串，多个区域用 | 分隔，每个区域最多 16 个顶点，最多 32 个区域" },
                plate: { type: "string", description: '（可选）车牌号，如"京AHA322"，用于规避限行路段，支持 6 位传统和 7 位新能源车牌' },
                cartype: { type: "string", description: "（可选）车辆类型：0 普通燃油（默认）、1 纯电动、2 插电混动" },
                ferry: { type: "string", description: "（可选）是否使用轮渡：0 使用（默认）、1 不使用" },
                show_fields: { type: "string", description: "（可选）控制返回字段，多个用逗号分隔。可选：cost（费用/耗时）、tmcs（路况详情）、navi（导航动作）、cities（途径城市）、polyline（坐标串）" },
            },
            required: ["origin", "destination"],
        },
    },
    // 9. 步行路径规划 v5
    {
        name: "maps_direction_walking",
        description: "步行路径规划（路径规划 2.0，v5 接口）。支持室内算路、多备选路线。",
        inputSchema: {
            type: "object",
            properties: {
                origin: { type: "string", description: '起点坐标，格式"经度,纬度"' },
                destination: { type: "string", description: '终点坐标，格式"经度,纬度"' },
                origin_id: { type: "string", description: "（可选）起点 POI ID" },
                destination_id: { type: "string", description: "（可选）终点 POI ID" },
                isindoor: { type: "string", description: "（可选）是否需要室内算路：0 不需要（默认）、1 需要" },
                alternative_route: { type: "string", description: "（可选）返回备选路线条数：1、2、3，不传默认返回 1 条" },
                show_fields: { type: "string", description: "（可选）控制返回字段，可选：cost（耗时）、navi（导航动作）、polyline（坐标串）" },
            },
            required: ["origin", "destination"],
        },
    },
    // 10. 骑行路径规划 v5
    {
        name: "maps_bicycling",
        description: "骑行路径规划（路径规划 2.0，v5 接口）。考虑单行线、封路等。",
        inputSchema: {
            type: "object",
            properties: {
                origin: { type: "string", description: '起点坐标，格式"经度,纬度"' },
                destination: { type: "string", description: '终点坐标，格式"经度,纬度"' },
                alternative_route: { type: "string", description: "（可选）返回备选路线条数：1、2、3" },
                show_fields: { type: "string", description: "（可选）控制返回字段，可选：cost（耗时）、navi（导航动作）、polyline（坐标串）" },
            },
            required: ["origin", "destination"],
        },
    },
    // 11. 公交/综合路径规划 v5
    {
        name: "maps_direction_transit_integrated",
        description: "公共交通路径规划（路径规划 2.0，v5 接口）。涵盖公交、地铁、火车、跨城交通。",
        inputSchema: {
            type: "object",
            properties: {
                origin: { type: "string", description: '起点坐标，格式"经度,纬度"' },
                destination: { type: "string", description: '终点坐标，格式"经度,纬度"' },
                city1: { type: "string", description: "起点所在城市，citycode" },
                city2: { type: "string", description: "（可选）终点所在城市，citycode，跨城时必填" },
                originpoi: { type: "string", description: "（可选）起点 POI ID，与 destinationpoi 成组使用" },
                destinationpoi: { type: "string", description: "（可选）终点 POI ID，与 originpoi 成组使用" },
                ad1: { type: "string", description: "（可选）起点 adcode" },
                ad2: { type: "string", description: "（可选）终点 adcode" },
                strategy: { type: "string", description: "（可选）换乘策略：0 推荐（默认）、1 最经济、2 最少换乘、3 最少步行、4 最舒适、5 不乘地铁、6 地铁图模式、7 地铁优先、8 时间最短" },
                AlternativeRoute: { type: "string", description: "（可选）返回方案条数，1-10，默认 5" },
                nightflag: { type: "string", description: "（可选）是否考虑夜班车：0 不考虑（默认）、1 考虑" },
                date: { type: "string", description: "（可选）出行日期，格式 2026-03-15" },
                time: { type: "string", description: "（可选）出行时间，格式 9-54" },
                show_fields: { type: "string", description: "（可选）控制返回字段，可选：cost（耗时/票价）、navi（导航动作）、polyline（坐标串）" },
            },
            required: ["origin", "destination", "city1"],
        },
    },
    // 12. 距离测量
    {
        name: "maps_distance",
        description: "测量起点到终点的距离（直线距离、驾车距离或步行距离）。",
        inputSchema: {
            type: "object",
            properties: {
                origins: { type: "string", description: '起点坐标，支持多点用 | 分隔，格式"经度,纬度|经度,纬度"' },
                destination: { type: "string", description: '终点坐标，格式"经度,纬度"' },
                type: { type: "string", description: "（可选）测量类型：0 直线距离、1 驾车距离（默认）、3 步行距离" },
            },
            required: ["origins", "destination"],
        },
    },
];
async function handleGeo(args) {
    return amapGet("/v3/geocode/geo", { address: args.address, city: args.city ?? "" });
}
async function handleRegeocode(args) {
    return amapGet("/v3/geocode/regeo", { location: args.location });
}
async function handleIpLocation(args) {
    return amapGet("/v3/ip", { ip: args.ip });
}
async function handleWeather(args) {
    return amapGet("/v3/weather/weatherInfo", { city: args.city, extensions: "all" });
}
async function handleTextSearch(args) {
    return amapGet("/v5/place/text", {
        keywords: args.keywords,
        types: args.types ?? "",
        region: args.region ?? "",
        city_limit: args.city_limit ?? "",
        show_fields: args.show_fields ?? "",
        page_num: args.page_num ?? "1",
        page_size: args.page_size ?? "10",
    });
}
async function handleAroundSearch(args) {
    return amapGet("/v5/place/around", {
        location: args.location,
        keywords: args.keywords ?? "",
        types: args.types ?? "",
        radius: args.radius ?? "5000",
        sortrule: args.sortrule ?? "",
        region: args.region ?? "",
        city_limit: args.city_limit ?? "",
        show_fields: args.show_fields ?? "",
        page_num: args.page_num ?? "1",
        page_size: args.page_size ?? "10",
    });
}
async function handleSearchDetail(args) {
    return amapGet("/v5/place/detail", {
        id: args.id,
        show_fields: args.show_fields ?? "",
    });
}
async function handleDriving(args) {
    return amapGet("/v5/direction/driving", {
        origin: args.origin,
        destination: args.destination,
        origin_id: args.origin_id ?? "",
        destination_id: args.destination_id ?? "",
        destination_type: args.destination_type ?? "",
        strategy: args.strategy ?? "",
        waypoints: args.waypoints ?? "",
        avoidpolygons: args.avoidpolygons ?? "",
        plate: args.plate ?? "",
        cartype: args.cartype ?? "",
        ferry: args.ferry ?? "",
        show_fields: args.show_fields ?? "",
    });
}
async function handleWalking(args) {
    return amapGet("/v5/direction/walking", {
        origin: args.origin,
        destination: args.destination,
        origin_id: args.origin_id ?? "",
        destination_id: args.destination_id ?? "",
        isindoor: args.isindoor ?? "",
        alternative_route: args.alternative_route ?? "",
        show_fields: args.show_fields ?? "",
    });
}
async function handleBicycling(args) {
    return amapGet("/v5/direction/bicycling", {
        origin: args.origin,
        destination: args.destination,
        alternative_route: args.alternative_route ?? "",
        show_fields: args.show_fields ?? "",
    });
}
async function handleTransit(args) {
    return amapGet("/v5/direction/transit/integrated", {
        origin: args.origin,
        destination: args.destination,
        city1: args.city1,
        city2: args.city2 ?? "",
        originpoi: args.originpoi ?? "",
        destinationpoi: args.destinationpoi ?? "",
        ad1: args.ad1 ?? "",
        ad2: args.ad2 ?? "",
        strategy: args.strategy ?? "",
        AlternativeRoute: args.AlternativeRoute ?? "",
        nightflag: args.nightflag ?? "",
        date: args.date ?? "",
        time: args.time ?? "",
        show_fields: args.show_fields ?? "",
    });
}
async function handleDistance(args) {
    return amapGet("/v3/distance", {
        origins: args.origins,
        destination: args.destination,
        type: args.type ?? "1",
    });
}
const HANDLERS = {
    maps_geo: handleGeo,
    maps_regeocode: handleRegeocode,
    maps_ip_location: handleIpLocation,
    maps_weather: handleWeather,
    maps_text_search: handleTextSearch,
    maps_around_search: handleAroundSearch,
    maps_search_detail: handleSearchDetail,
    maps_direction_driving: handleDriving,
    maps_direction_walking: handleWalking,
    maps_bicycling: handleBicycling,
    maps_direction_transit_integrated: handleTransit,
    maps_distance: handleDistance,
};
// ─── Server ────────────────────────────────────────────────────────────────
const server = new Server({ name: "amap-mcp", version: "1.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
    })),
}));
server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    const handler = HANDLERS[name];
    if (!handler) {
        return {
            content: [{ type: "text", text: `Unknown tool: ${name}` }],
            isError: true,
        };
    }
    try {
        const result = await handler((args ?? {}));
        return {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
    }
    catch (err) {
        return {
            content: [{ type: "text", text: String(err) }],
            isError: true,
        };
    }
});
const transport = new StdioServerTransport();
await server.connect(transport);
