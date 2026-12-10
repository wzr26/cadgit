using Autodesk.AutoCAD.DatabaseServices;

namespace CadGit.AutoCAD.Wt
{
    /// <summary>
    /// `INSUNITS` (`UnitsValue`) → đơn vị repo (`mm/cm/m/km/in/ft`, D15).
    /// Giá trị khác ném `Mapping.MappingException` (repo từ chối ở CG_INIT).
    /// </summary>
    public static class UnitsMap
    {
        public static string ToUnitsString(UnitsValue units)
        {
            switch (units)
            {
                case UnitsValue.Millimeters: return "mm";
                case UnitsValue.Centimeters: return "cm";
                case UnitsValue.Meters: return "m";
                case UnitsValue.Kilometers: return "km";
                case UnitsValue.Inches: return "in";
                case UnitsValue.Feet: return "ft";
                default: throw new Mapping.MappingException("đơn vị bản vẽ không hỗ trợ: " + units);
            }
        }

        public static UnitsValue ToUnitsValue(string units)
        {
            switch (units)
            {
                case "mm": return UnitsValue.Millimeters;
                case "cm": return UnitsValue.Centimeters;
                case "m": return UnitsValue.Meters;
                case "km": return UnitsValue.Kilometers;
                case "in": return UnitsValue.Inches;
                case "ft": return UnitsValue.Feet;
                default: throw new Mapping.MappingException("đơn vị kho bản vẽ không hợp lệ: " + units);
            }
        }
    }
}
