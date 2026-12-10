using Newtonsoft.Json.Linq;

namespace CadGit.AutoCAD.Mapping.Tests
{
    /// <summary>
    /// Gom DTO + props thành object working-tree cho `EntityConverter.ToBlob`.
    /// </summary>
    public static class WtBuilder
    {
        public static JObject Props(string color = "bylayer", string linetype = "bylayer", string lineweight = "bylayer") =>
            new JObject { ["color"] = color, ["linetype"] = linetype, ["lineweight"] = lineweight };

        public static JObject Entity(string type, JObject geom, JObject props) =>
            new JObject { ["type"] = type, ["geom"] = geom, ["props"] = props };
    }
}
