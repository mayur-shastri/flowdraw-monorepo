const GradientButton = ({
    children,
    onClick,
    className = "",
    icon: Icon,
    ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon?: React.ElementType }) => (
    <button
        onClick={onClick}
        className={`fd-button fd-primary ${className}`}
        {...props}
    >
        {children}
        {Icon && <Icon className="w-5 h-5 ml-2" />}
    </button>
);

export default GradientButton;
