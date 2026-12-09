/* MYSHIFT CÉGES – pure reporting calculations.
 * Data access, organization scoping and authorization stay in company.js/RLS.
 */
(function(root){
  "use strict";
  function calculatePayroll(input){
    const value=input&&typeof input==="object"?input:{};
    const settings=value.settings&&typeof value.settings==="object"?value.settings:{};
    const adjustments=value.adjustments&&typeof value.adjustments==="object"?value.adjustments:{};
    const work=Math.max(0,Number(value.workHours)||0);
    const sick=Math.max(0,Number(value.sickHours)||0);
    const vacation=Math.max(0,Number(value.vacationHours)||0);
    const normalize=n=>value.clampAdjustments?Math.max(0,Number(n)||0):(Number(n)||0);
    const overtime=Math.min(work,normalize(adjustments.overtime_hours));
    const holiday=Math.min(work,normalize(adjustments.holiday_hours));
    const regular=Math.max(0,work-overtime);
    const rate=value.clampSettings?Math.max(0,Number(settings.hourly_rate)||0):(Number(settings.hourly_rate)||0);
    const overtimePercent=Number(settings.overtime_percent??150);
    const sickPercent=Number(settings.sick_leave_percent??70);
    const holidayPercent=Number(settings.holiday_percent??100);
    const otherAllowance=value.clampSettings?Math.max(0,Number(adjustments.other_allowance)||0):(Number(adjustments.other_allowance)||0);
    const vacationPay=rate*vacation;
    const total=vacationPay+rate*work+rate*overtime*(overtimePercent-100)/100+rate*holiday*holidayPercent/100+rate*sick*sickPercent/100+otherAllowance;
    return Object.freeze({work,sick,vacation,overtime,holiday,regular,rate,overtimePercent,sickPercent,holidayPercent,otherAllowance,vacationPay,total,payBasis:settings.pay_basis==="gross"?"gross":"net"});
  }
  root.myshiftCompanyCalculatePayroll=calculatePayroll;
})(typeof window!=="undefined"?window:globalThis);
