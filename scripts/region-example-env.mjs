// 测试专用：先于距离模块载入，避免读取使用者的家庭坐标或私有区域配置。
import { fileURLToPath } from 'node:url';

process.env.JOB_AGENT_REGION_CONFIG = fileURLToPath(new URL('../config/region.example.json', import.meta.url));
delete process.env.JOB_AGENT_HOME_LAT;
delete process.env.JOB_AGENT_HOME_LNG;
