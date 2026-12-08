// Only the parts of ECharts Zonedose uses. Named static imports let the
// bundler leave the rest out; ChartRenderer loads this module on demand.
import { BarChart, LineChart } from 'echarts/charts';
import { BrushComponent, GridComponent, TooltipComponent } from 'echarts/components';
import { init, use } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';

use([BarChart, LineChart, GridComponent, TooltipComponent, BrushComponent, CanvasRenderer]);

export { init };
